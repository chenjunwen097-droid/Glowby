from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade():
    # Conflict-review tables were appended to schema.sql/0002.sql after
    # existing databases had already passed 0002, so those databases never
    # got the five tables and GET /reviews fails. Create them idempotently
    # (fresh databases already have them via the 0001 schema.sql replay).
    # DDL matches schema.sql verbatim.
    op.execute("CREATE TABLE IF NOT EXISTS conflict_reviews(id text primary key,couple_id text not null references couples on delete cascade,requester_user_id text not null references users,evaluation_id text references relationship_evaluations,window_start_at bigint not null,window_end_at bigint not null,duration_sec int not null default 0,trigger_source text not null check(trigger_source in ('doll_tap_pause','guard_prompt','manual')),summary_text text not null,sufficient_evidence int not null default 0,evidence_counts_json text not null default '{}',evidence_gap_reasons_json text not null default '[]',tension_mode text not null default 'band' check(tension_mode='band'),peak_band text,cooldown_label text,recovery_minutes int,guidance_offered_count int not null default 0,guidance_accepted_count int not null default 0,what_worked_json text not null default '[]',missed_items_json text not null default '[]',my_perspective_json text,partner_perspective_json text,misunderstanding_point text,icebreakers_json text not null default '[]',visibility text not null default 'private' check(visibility in ('private','shared')),archived_memory_id text,idempotency_key text,created_at bigint not null,expires_at bigint not null,unique(couple_id,requester_user_id,idempotency_key))")
    op.execute('CREATE INDEX IF NOT EXISTS ix_conflict_reviews_couple_owner ON conflict_reviews(couple_id,requester_user_id,created_at)')
    op.execute("CREATE TABLE IF NOT EXISTS conflict_review_points(id text primary key,review_id text not null references conflict_reviews on delete cascade,seq int not null,offset_sec int not null,series text not null check(series in ('combined','user_a','user_b')),owner_user_id text references users,band text not null check(band in ('calm','fluctuating','heated')),pin_type text check(pin_type is null or pin_type in ('peak','ai_intervention','turning_point')),pin_label text,emotion_tags_json text not null default '[]',summary_text text,ai_action_text text,doll_light_state text,duration_hint_sec int)")
    op.execute('CREATE INDEX IF NOT EXISTS ix_conflict_review_points_review ON conflict_review_points(review_id,series,seq)')
    op.execute("CREATE TABLE IF NOT EXISTS conflict_review_shares(review_id text primary key references conflict_reviews on delete cascade,couple_id text not null references couples on delete cascade,inviter_user_id text not null references users,invitee_user_id text not null references users,status text not null check(status in ('pending','accepted','declined','revoked')),invited_at bigint not null,responded_at bigint)")
    op.execute("CREATE TABLE IF NOT EXISTS conflict_review_feedbacks(review_id text not null references conflict_reviews on delete cascade,user_id text not null references users,rating text not null check(rating in ('helpful','neutral','intrusive')),updated_at bigint not null,primary key(review_id,user_id))")
    op.execute('CREATE TABLE IF NOT EXISTS conflict_review_deletions(review_id text not null references conflict_reviews on delete cascade,user_id text not null references users,deleted_at bigint not null,primary key(review_id,user_id))')


def downgrade():
    raise RuntimeError("Restore a pre-migration backup")
