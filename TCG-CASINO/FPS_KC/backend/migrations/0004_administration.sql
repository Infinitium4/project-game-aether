ALTER TABLE accounts ADD COLUMN role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin'));
ALTER TABLE accounts ADD COLUMN disabled boolean NOT NULL DEFAULT false;
CREATE TABLE admin_audit (
    operation_id uuid PRIMARY KEY,
    actor_id uuid REFERENCES accounts(user_id) ON DELETE SET NULL,
    target_id uuid REFERENCES accounts(user_id) ON DELETE SET NULL,
    action text NOT NULL,
    details jsonb NOT NULL CHECK (jsonb_typeof(details)='object'),
    reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 160),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_recent ON admin_audit(created_at DESC);
