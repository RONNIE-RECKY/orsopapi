-- Each garage's call-out price is now its diagnosis fee.
UPDATE "providers"
SET "rates" = ("rates" - 'callout') || jsonb_build_object('diagnosis', "rates" -> 'callout')
WHERE "rates" ? 'callout';
