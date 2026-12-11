-- Run only after R9 schema installation. Read-only, no private case/file data.
select jsonb_build_object(
 'enabled',enabled,'account_erasure_enabled',account_erasure_enabled,
 'orphan_grace_seconds',extract(epoch from orphan_grace),
 'feedback_grace_seconds',extract(epoch from feedback_grace),
 'review_recorded',reviewed_at is not null or review_reference is not null
) as policy_state from app_private.privacy_retention_policy where singleton;
