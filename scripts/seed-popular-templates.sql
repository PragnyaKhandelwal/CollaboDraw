-- Run once against an existing MySQL/Aiven database, before deploying the template fix.
-- Reuse old keys where possible so existing usage counts are retained.
UPDATE templates AS old_template
LEFT JOIN templates AS new_template ON new_template.template_key = 'team-brainstorm'
SET old_template.template_key = 'team-brainstorm', old_template.is_featured = TRUE
WHERE old_template.template_key = 'team_brainstorm' AND new_template.template_id IS NULL;

UPDATE templates AS old_template
LEFT JOIN templates AS new_template ON new_template.template_key = 'product-roadmap'
SET old_template.template_key = 'product-roadmap', old_template.is_featured = TRUE
WHERE old_template.template_key = 'product_roadmap' AND new_template.template_id IS NULL;

UPDATE templates AS old_template
LEFT JOIN templates AS new_template ON new_template.template_key = 'product-roadmap'
SET old_template.template_key = 'product-roadmap', old_template.is_featured = TRUE
WHERE old_template.template_key = 'roadmap' AND new_template.template_id IS NULL;

INSERT INTO templates (template_key, name, description, category, icon, plan, is_new, is_featured, usage_count)
VALUES
    ('team-brainstorm', 'Team Brainstorm', 'Collaborate with sticky notes and ideas.', 'Collaboration', 'zap', 'FREE', FALSE, TRUE, 0),
    ('product-roadmap', 'Product Roadmap', 'Track features and milestones.', 'Project Management', 'bar-chart', 'PRO', FALSE, TRUE, 0)
ON DUPLICATE KEY UPDATE is_featured = TRUE;
