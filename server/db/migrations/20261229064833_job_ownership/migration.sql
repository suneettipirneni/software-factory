ALTER TABLE `jobs` ADD `owner` text;
--> statement-breakpoint
-- One-time upgrade only. Never infer ownership from later renderer writes.
-- Preserve unambiguous saved sessions, preferring launch receipts and goal reservations.
WITH candidates AS (
  SELECT json_extract(step.value,'$.job') AS job, 1 AS priority,
         json_object('kind','goal','goal',g.id,'id',json_extract(step.value,'$.id'),
                     'repo',json_extract(g.body,'$.repo')) AS owner
    FROM goals g, json_each(g.body,'$.steps') step
  UNION ALL
  SELECT job, 2, json_patch('{}', json_object(
    'kind',CASE WHEN json_extract(body,'$.side') THEN 'side' ELSE 'delivery' END,
    'id',source,'repo',json_extract(body,'$.repo'),'report',json_extract(body,'$.report'),
    'replaces',json_extract(body,'$.replaces'),
    'requires',json_extract(body,'$.requires'),'parent',json_extract(body,'$.parent')))
    FROM session_admissions
  UNION ALL
  SELECT json_extract(t.value,'$.job'),3,json_patch('{}',json_object(
    'kind',CASE WHEN json_extract(t.value,'$.side') THEN 'side' ELSE 'delivery' END,
    'id',json_extract(t.value,'$.id'),'repo',json_extract(t.value,'$.repo'),
    'report',json_extract(t.value,'$.report'),'replaces',json_extract(t.value,'$.replaces'),
    'requires',json_extract(t.value,'$.requires'),
    'parent',json_extract(t.value,'$.parent'),'supersededBy',a.job))
    FROM state s, json_each(s.body) t
    LEFT JOIN session_admissions a ON a.source=json_extract(t.value,'$.id')
    WHERE s.name='tasks' AND json_extract(t.value,'$.source')='Codex'
      AND json_extract(t.value,'$.goal') IS NULL
      AND json_type(t.value,'$.id')='integer' AND json_type(t.value,'$.repo')='text'
), ranked AS (
  SELECT *, min(priority) OVER (PARTITION BY job) AS best FROM candidates
), unique_owners AS (
  SELECT job, owner FROM ranked WHERE priority=best GROUP BY job HAVING count(*)=1
)
UPDATE jobs SET owner=u.owner FROM unique_owners u WHERE jobs.id=u.job;
