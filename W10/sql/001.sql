BEGIN;
CREATE TABLE IF NOT EXISTS rooms (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text UNIQUE NOT NULL,
    name text NOT NULL,
    last_seq bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attachments (
    id uuid PRIMARY KEY,
    room_id uuid NOT NULL REFERENCES rooms,
    upload_session_id uuid NOT NULL,
    status text NOT NULL CHECK(status IN ('uploading','pending','attached','deleting')),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS attachment_expiry ON attachments(status,expires_at);
CREATE TABLE IF NOT EXISTS attachment_variants (
    attachment_id uuid NOT NULL REFERENCES attachments ON DELETE CASCADE,
    kind text NOT NULL,
    object_key text UNIQUE NOT NULL,
    mime_type text NOT NULL,
    width int NOT NULL,
    height int NOT NULL,
    byte_size int NOT NULL,
    PRIMARY KEY(attachment_id,kind)
);

CREATE TABLE IF NOT EXISTS messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id uuid NOT NULL REFERENCES rooms,
    room_seq bigint NOT NULL,
    sender_session_id uuid NOT NULL,
    sender_name text NOT NULL,
    client_message_id uuid NOT NULL,
    body_format text NOT NULL DEFAULT 'tiptap-json',
    body_version int NOT NULL DEFAULT 1,
    body_json jsonb,
    attachment_id uuid UNIQUE REFERENCES attachments,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(room_id,room_seq),
    UNIQUE(room_id,sender_session_id,client_message_id)
);

COMMIT;

