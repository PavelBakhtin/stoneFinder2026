begin;

alter table public.listings
  add column if not exists edit_version integer not null default 0;

create or replace function public.update_listing_with_images(
  p_listing_id uuid,
  p_expected_version integer,
  p_fields jsonb,
  p_image_urls text[]
)
returns text[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  previous public.listings%rowtype;
  edited public.listings%rowtype;
  gallery text[];
  removed text[];
  deleted_count integer;
begin
  select l.* into previous from public.listings l
  where l.id = p_listing_id and l.user_id = auth.uid()
  for update;

  if not found then
    raise exception 'Listing unavailable' using errcode = 'P0002';
  end if;
  if previous.edit_version is distinct from p_expected_version then
    raise exception 'Listing changed' using errcode = 'SF001';
  end if;

  if p_image_urls is null or cardinality(p_image_urls) > 3
     or cardinality(p_image_urls) <> (select count(distinct url) from unnest(p_image_urls) as images(url))
     or exists (select from unnest(p_image_urls) as images(url) where btrim(url) = '') then
    raise exception 'Invalid gallery' using errcode = '22023';
  end if;

  if jsonb_typeof(p_fields) is distinct from 'object'
     or not (p_fields ?& array['listing_type','material_type','manufacturer','decor',
       'length','width','thickness','price','price_currency','city','phone','description']) then
    raise exception 'Incomplete listing' using errcode = '22023';
  end if;

  select * into edited from jsonb_populate_record(null::public.listings, p_fields);
  if edited.listing_type = 'WANTED' and cardinality(p_image_urls) > 0 then
    raise exception 'Unexpected photos for wanted listing' using errcode = '22023';
  end if;

  select coalesce(array_agg(i.image_url::text order by i.position), array[]::text[])
  into gallery from public.listing_images i where i.listing_id = p_listing_id;

  select coalesce(array_agg(distinct url), array[]::text[]) into removed
  from unnest(array_append(gallery, previous.image_url::text)) as old(url)
  where url is not null and not (url = any(p_image_urls));

  update public.listings set
    listing_type = edited.listing_type, material_type = edited.material_type,
    manufacturer = edited.manufacturer, decor = edited.decor,
    length = edited.length, width = edited.width, thickness = edited.thickness,
    price = edited.price, price_currency = edited.price_currency,
    city = edited.city, phone = edited.phone, description = edited.description,
    image_url = p_image_urls[1], edit_version = previous.edit_version + 1
  where id = p_listing_id and user_id = auth.uid();

  if not found then
    raise exception 'Listing update denied' using errcode = '42501';
  end if;

  if gallery is distinct from p_image_urls then
    delete from public.listing_images where listing_id = p_listing_id;
    get diagnostics deleted_count = row_count;
    if deleted_count <> cardinality(gallery) then
      raise exception 'Gallery update denied' using errcode = '42501';
    end if;
    insert into public.listing_images (listing_id, image_url, position)
    select p_listing_id, images.url, (images.ordinality - 1)::integer
    from unnest(p_image_urls) with ordinality as images(url, ordinality);
  end if;

  return removed;
end;
$$;

revoke all on function public.update_listing_with_images(uuid, integer, jsonb, text[])
  from public, anon;
grant execute on function public.update_listing_with_images(uuid, integer, jsonb, text[])
  to authenticated;

notify pgrst, 'reload schema';
commit;
