const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { getPool, sql, isDBConnected } = require('../config/db');

// ============================================
// GET /api/celebrities — Lấy tất cả danh nhân
// Bao gồm: tên thời kỳ + danh sách lĩnh vực
// ============================================
router.get('/', async (req, res) => {
  try {
    const pool = getPool();

    // Lấy danh sách danh nhân kèm thời kỳ
    const result = await pool.request().query(`
      SELECT 
        c.id, c.name, c.alternative_name, 
        c.birth_date, c.death_date, c.nationality,
        c.summary, c.avatar_image, c.created_at,
        hp.name AS period_name
      FROM celebrities c
      LEFT JOIN historical_periods hp ON c.historical_period_id = hp.id
      ORDER BY c.name
    `);

    // Lấy tất cả quan hệ danh nhân - lĩnh vực
    const fieldsResult = await pool.request().query(`
      SELECT cf.celebrity_id, f.id AS field_id, f.name AS field_name
      FROM celebrity_fields cf
      JOIN fields f ON cf.field_id = f.id
    `);

    // Gộp lĩnh vực vào từng danh nhân
    const celebrities = result.recordset.map(celeb => ({
      ...celeb,
      fields: fieldsResult.recordset
        .filter(f => f.celebrity_id === celeb.id)
        .map(f => ({ id: f.field_id, name: f.field_name })),
    }));

    res.json(celebrities);
  } catch (error) {
    console.error('Lỗi lấy danh sách danh nhân:', error.message);
    res.status(500).json({ error: 'Không thể lấy danh sách danh nhân' });
  }
});

// ============================================
// GET /api/celebrities/:id — Lấy chi tiết 1 danh nhân
// ============================================
router.get('/:id', async (req, res) => {
  try {
    const pool = getPool();
    const id = parseInt(req.params.id);

    // Thông tin danh nhân
    const result = await pool.request()
      .input('id', sql.Int, id)
      .query(`
        SELECT 
          c.id, c.name, c.alternative_name,
          c.birth_date, c.death_date, c.nationality,
          c.summary, c.avatar_image, c.created_at,
          c.historical_period_id,
          hp.name AS period_name, hp.description AS period_description
        FROM celebrities c
        LEFT JOIN historical_periods hp ON c.historical_period_id = hp.id
        WHERE c.id = @id
      `);

    if (result.recordset.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy danh nhân' });
    }

    // Lĩnh vực của danh nhân
    const fieldsResult = await pool.request()
      .input('id', sql.Int, id)
      .query(`
        SELECT f.id, f.name, f.description
        FROM celebrity_fields cf
        JOIN fields f ON cf.field_id = f.id
        WHERE cf.celebrity_id = @id
      `);

    // Câu chuyện của danh nhân
    const storiesResult = await pool.request()
      .input('id', sql.Int, id)
      .query(`
        SELECT id, title, view_count, created_at
        FROM stories
        WHERE celebrity_id = @id
        ORDER BY created_at DESC
      `);

    const celebrity = {
      ...result.recordset[0],
      fields: fieldsResult.recordset,
      stories: storiesResult.recordset,
    };

    res.json(celebrity);
  } catch (error) {
    console.error('Lỗi lấy chi tiết danh nhân:', error.message);
    res.status(500).json({ error: 'Không thể lấy thông tin danh nhân' });
  }
});

// ============================================
// GET /api/celebrities/field/:fieldId — Lấy danh nhân theo lĩnh vực
// ============================================
router.get('/field/:fieldId', async (req, res) => {
  try {
    const pool = getPool();
    const result = await pool.request()
      .input('fieldId', sql.Int, req.params.fieldId)
      .query(`
        SELECT 
          c.id, c.name, c.alternative_name,
          c.birth_date, c.death_date, c.nationality,
          c.summary, c.avatar_image,
          hp.name AS period_name
        FROM celebrities c
        JOIN celebrity_fields cf ON c.id = cf.celebrity_id
        LEFT JOIN historical_periods hp ON c.historical_period_id = hp.id
        WHERE cf.field_id = @fieldId
        ORDER BY c.name
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy danh nhân theo lĩnh vực:', error.message);
    res.status(500).json({ error: 'Không thể lấy danh nhân theo lĩnh vực' });
  }
});

// ============================================
// POST /api/celebrities — Thêm vĩ nhân mới
// ============================================
router.post('/', async (req, res) => {
  try {
    const {
      name,
      realName,
      birthYear,
      deathYear,
      lifespan,
      category,
      categoryLabel,
      shortDescription,
      fullBio,
      image,
      tags,
      achievements,
      era,
      facts,
      galleryImages,
      related
    } = req.body;

    if (!name || name.trim() === '') {
      return res.status(400).json({ error: 'Tên vĩ nhân không được để trống' });
    }

    // 1. Tạo slug ID tự động từ tên
    const slugify = (str) => {
      if (!str) return '';
      return str
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .replace(/([^a-z0-9\s-]|)/g, '')
        .trim()
        .replace(/\s+/g, '-');
    };

    const slugId = slugify(name);

    // 2. Cập nhật cơ sở dữ liệu nếu có kết nối
    let dbConnected = false;
    try {
      dbConnected = isDBConnected();
    } catch (e) {
      dbConnected = false;
    }

    let databaseInserted = false;
    if (dbConnected) {
      try {
        const pool = getPool();
        
        // Tìm thời kỳ tương ứng
        let periodId = null;
        if (era) {
          const periodsResult = await pool.request().query('SELECT id, name FROM historical_periods');
          const matchedPeriod = periodsResult.recordset.find(p => 
            p.name.toLowerCase().includes(era.toLowerCase()) || 
            era.toLowerCase().includes(p.name.toLowerCase())
          );
          if (matchedPeriod) {
            periodId = matchedPeriod.id;
          }
        }

        // Tạo summary bằng cách gộp mô tả và thành tựu
        let dbSummary = fullBio || shortDescription || '';
        if (achievements && achievements.length > 0) {
          dbSummary += '\n\nThành tựu chính:\n' + achievements.map(a => `• ${a}`).join('\n');
        }
        if (facts && facts.length > 0) {
          dbSummary += '\n\nSự thật thú vị:\n' + facts.map(f => `- ${f}`).join('\n');
        }

        // Thực hiện INSERT vào bảng celebrities
        const insertResult = await pool.request()
          .input('name', sql.NVarChar(100), name)
          .input('alternative_name', sql.NVarChar(100), realName || null)
          .input('birth_date', sql.NVarChar(50), birthYear ? birthYear.toString() : null)
          .input('death_date', sql.NVarChar(50), deathYear ? deathYear.toString() : null)
          .input('nationality', sql.NVarChar(50), 'Việt Nam')
          .input('summary', sql.NVarChar(sql.MAX), dbSummary)
          .input('avatar_image', sql.NVarChar(255), image || null)
          .input('historical_period_id', sql.Int, periodId)
          .query(`
            INSERT INTO celebrities (name, alternative_name, birth_date, death_date, nationality, summary, avatar_image, historical_period_id)
            OUTPUT INSERTED.id
            VALUES (@name, @alternative_name, @birth_date, @death_date, @nationality, @summary, @avatar_image, @historical_period_id)
          `);
        
        const newCelebId = insertResult.recordset[0].id;

        // Liên kết với các lĩnh vực tương ứng
        if (tags && tags.length > 0) {
          const fieldsResult = await pool.request().query('SELECT id, name FROM fields');
          for (const tag of tags) {
            const matchedField = fieldsResult.recordset.find(f => f.name.toLowerCase() === tag.toLowerCase() || tag.toLowerCase().includes(f.name.toLowerCase()));
            if (matchedField) {
              await pool.request()
                .input('celebrityId', sql.Int, newCelebId)
                .input('fieldId', sql.Int, matchedField.id)
                .query('INSERT INTO celebrity_fields (celebrity_id, field_id) VALUES (@celebrityId, @fieldId)');
            }
          }
        }

        // Thêm bài viết liên quan vào bảng stories (DB)
        if (related && related.length > 0) {
          for (const story of related) {
            if (story.title && story.content) {
              await pool.request()
                .input('title', sql.NVarChar(200), story.title)
                .input('content', sql.NVarChar(sql.MAX), story.content)
                .input('celebrityId', sql.Int, newCelebId)
                .query(`
                  INSERT INTO stories (title, content, view_count, celebrity_id)
                  VALUES (@title, @content, 0, @celebrityId)
                `);
            }
          }
        }

        databaseInserted = true;
        console.log(`✅ Đã thêm vĩ nhân ${name} vào SQL Server (ID: ${newCelebId})`);
      } catch (dbErr) {
        console.error('❌ Lỗi thêm vĩ nhân vào DB, vẫn tiến hành ghi tệp JSON:', dbErr.message);
      }
    }

    // 3. Ghi đồng thời vào các tệp JSON dự phòng ở cả Backend và Frontend
    const newFigure = {
      id: slugId,
      name,
      realName: realName || name,
      birthYear: parseInt(birthYear) || null,
      deathYear: parseInt(deathYear) || null,
      lifespan: lifespan || `${birthYear || ''} – ${deathYear || ''}`,
      category: category || 'anh-hung',
      categoryLabel: categoryLabel || 'Anh hùng dân tộc',
      shortDescription: shortDescription || '',
      fullBio: fullBio || '',
      image: image || '',
      thumbnail: image || '',
      featured: false,
      tags: tags || [],
      achievements: achievements || [],
      era: era || 'Lịch sử',
      facts: facts || [],
      galleryImages: galleryImages || [],
      related: related || []
    };

    const backendJsonPath = path.join(__dirname, '../data/figures.json');
    const frontendJsonPath = path.resolve(__dirname, '../../frontend-/src/data/figures.json');
    
    let jsonSavedCount = 0;
    [backendJsonPath, frontendJsonPath].forEach(jsonPath => {
      try {
        if (fs.existsSync(jsonPath)) {
          const fileData = fs.readFileSync(jsonPath, 'utf8');
          const dataList = JSON.parse(fileData);
          
          // Tránh trùng lặp id
          const filtered = dataList.filter(item => item.id !== slugId);
          filtered.push(newFigure);
          
          fs.writeFileSync(jsonPath, JSON.stringify(filtered, null, 2), 'utf8');
          jsonSavedCount++;
          console.log(`✅ Đã cập nhật tệp JSON thành công: ${jsonPath}`);
        } else {
          console.warn(`⚠️ Đường dẫn tệp JSON không tồn tại để ghi: ${jsonPath}`);
        }
      } catch (err) {
        console.error(`❌ Lỗi khi ghi tệp JSON tại ${jsonPath}:`, err.message);
      }
    });

    res.status(201).json({
      message: 'Thêm vĩ nhân thành công!',
      id: slugId,
      databaseInserted,
      jsonSavedCount,
      figure: newFigure
    });

  } catch (error) {
    console.error('❌ Lỗi route POST /api/celebrities:', error.message);
    res.status(500).json({ error: 'Đã xảy ra lỗi khi thêm vĩ nhân vào hệ thống.' });
  }
});

module.exports = router;
