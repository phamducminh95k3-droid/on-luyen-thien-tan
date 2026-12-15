const express = require('express');
const { q } = require('../db');
const { ah } = require('../lib/http');
const settings = require('../lib/settings');
const r = express.Router();

r.get('/info', ah(async (req, res) => {
  const s = await settings.all();
  res.json({
    schoolName: s.school_name, appName: s.app_name,
    logoUrl: s.logo_file_id ? `/api/files/${s.logo_file_id}` : null,
    mode: s.mode, setupDone: !!s.setup_done, maintenance: s.maintenance && s.maintenance.on ? { message: s.maintenance.message, until: s.maintenance.until } : null,
  });
}));

// Danh sách lớp đang mở đăng ký (năm học hiện hành) — chỉ tên lớp
r.get('/classes', ah(async (req, res) => {
  const { rows } = await q(
    `SELECT c.id, c.name, c.grade FROM classes c JOIN school_years y ON y.id = c.school_year_id
      WHERE y.is_current AND c.deleted_at IS NULL AND c.reg_open
        AND (c.reg_deadline IS NULL OR c.reg_deadline > now()) AND c.join_code_hash IS NOT NULL
      ORDER BY c.grade, c.name`);
  res.json({ classes: rows });
}));
module.exports = r;
