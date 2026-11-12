UPDATE attachments SET status = 'removed' WHERE owner_type = 'support_request';
DROP TABLE support_request_events;
DROP TABLE support_requests;
DROP SEQUENCE support_request_seq;
