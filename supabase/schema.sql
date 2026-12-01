-- Jalankan di Supabase SQL Editor.
-- Tabel menyimpan seluruh state kedai sebagai satu dokumen JSON.
create table if not exists public.kedai_state (
  id integer primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- Hanya service role (server) yang boleh membaca/menulis.
-- Jangan membuat policy untuk anon/authenticated.
alter table public.kedai_state enable row level security;

-- Bucket gambar menu/QRIS. Gambar memang publik agar bisa tampil di browser.
insert into storage.buckets (id, name, public)
values ('kedai-uploads', 'kedai-uploads', true)
on conflict (id) do update set public = true;

-- Batasi tipe dan ukuran unggahan (opsional, tergantung versi Supabase).
update storage.buckets
set file_size_limit = 3145728,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']
where id = 'kedai-uploads';
