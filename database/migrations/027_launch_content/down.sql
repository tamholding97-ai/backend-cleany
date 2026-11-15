-- Removes what 027 added, if it is still as 027 wrote it
DELETE FROM help_articles WHERE id::text LIKE '5a1d0000-0000-4000-8300-%' AND updated_by IS NULL;
DELETE FROM legal_documents d
 WHERE d.changes_en = $c$First full version.$c$ AND d.published_by IS NULL
   AND NOT EXISTS (SELECT 1 FROM legal_acceptances a WHERE a.kind = d.kind AND a.version = d.version);
