alter table public.messages
  drop constraint if exists messages_type_check;

alter table public.messages
  add constraint messages_type_check
  check (type = any (array['text','image','file','audio','call_log']));

alter table public.messages
  drop constraint if exists messages_content_valid;

alter table public.messages
  add constraint messages_content_valid
  check (
    deleted_at is not null
    or (type = 'text' and content is not null
        and char_length(btrim(content)) between 1 and 5000
        and media_path is null and file_name is null
        and file_size is null and audio_duration_ms is null
        and call_id is null)
    or (type = 'image' and media_path is not null
        and file_name is null and file_size is null
        and audio_duration_ms is null and call_id is null)
    or (type = 'file' and media_path is not null
        and file_name is not null and file_size is not null
        and content is null and audio_duration_ms is null
        and call_id is null)
    or (type = 'audio' and media_path is not null
        and audio_duration_ms is not null and file_name is null
        and file_size is null and content is null
        and call_id is null)
    or (type = 'call_log' and call_id is not null
        and content is not null and media_path is null
        and file_name is null and file_size is null
        and audio_duration_ms is null)
  );

  