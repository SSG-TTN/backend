const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { getPool, isDBConnected } = require('../config/db');

// Tải dữ liệu dự phòng từ figures.json
let localFigures = [];
try {
  const dataPath = path.join(__dirname, '../data/figures.json');
  if (fs.existsSync(dataPath)) {
    localFigures = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    console.log(`✅ Loaded ${localFigures.length} local figures for chatbot context fallback.`);
  }
} catch (error) {
  console.error('❌ Không thể tải figures.json dự phòng cho chatbot:', error.message);
}

// Hàm định dạng thông tin danh nhân thành văn bản ngữ cảnh
function formatFigure(fig) {
  const name = fig.name || '';
  const realName = fig.realName || fig.alternative_name || '';
  const era = fig.era || fig.period_name || '';
  const lifespan = fig.lifespan || `${fig.birth_date || ''} - ${fig.death_date || ''}`;
  const tags = fig.tags || (fig.fields ? fig.fields.map(f => f.name) : []);
  const desc = fig.shortDescription || fig.summary || '';
  const achievements = fig.achievements || [];

  let text = `- **${name}**${realName ? ` (Tên thật/tên khác: ${realName})` : ''}\n`;
  if (era) text += `  Thời kỳ: ${era}\n`;
  if (lifespan && lifespan.trim() !== '-') text += `  Thời gian: ${lifespan}\n`;
  if (tags && tags.length > 0) text += `  Lĩnh vực: ${tags.join(', ')}\n`;
  if (desc) text += `  Mô tả: ${desc}\n`;
  if (achievements && achievements.length > 0) {
    text += `  Thành tựu chính:\n`;
    achievements.forEach(a => {
      text += `    * ${a}\n`;
    });
  }
  return text;
}

// POST /api/chatbot
router.post('/', async (req, res) => {
  try {
    const { message, history } = req.body;
    
    if (!message || message.trim() === '') {
      return res.status(400).json({ error: 'Nội dung tin nhắn không được để trống' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'your_gemini_api_key') {
      return res.status(400).json({
        error: 'Chưa cấu hình API Key cho Gemini! Vui lòng thiết lập biến GEMINI_API_KEY trong file .env của Backend.'
      });
    }

    // 1. Thu thập dữ liệu ngữ cảnh
    let contextFigures = [];
    let dbConnected = false;

    try {
      dbConnected = isDBConnected();
    } catch (e) {
      dbConnected = false;
    }

    if (dbConnected) {
      try {
        const pool = getPool();
        // Lấy tất cả danh nhân
        const celebsResult = await pool.request().query(`
          SELECT 
            c.id, c.name, c.alternative_name, 
            c.birth_date, c.death_date, c.nationality,
            c.summary,
            hp.name AS period_name
          FROM celebrities c
          LEFT JOIN historical_periods hp ON c.historical_period_id = hp.id
        `);

        // Lấy tất cả lĩnh vực
        const fieldsResult = await pool.request().query(`
          SELECT cf.celebrity_id, f.name AS field_name
          FROM celebrity_fields cf
          JOIN fields f ON cf.field_id = f.id
        `);

        // Gộp dữ liệu
        contextFigures = celebsResult.recordset.map(celeb => {
          const fields = fieldsResult.recordset
            .filter(f => f.celebrity_id === celeb.id)
            .map(f => ({ name: f.field_name }));
          return {
            ...celeb,
            fields
          };
        });
      } catch (dbErr) {
        console.error('⚠️ Lỗi truy vấn DB khi lấy ngữ cảnh chatbot, dùng fallback JSON:', dbErr.message);
        contextFigures = localFigures;
      }
    } else {
      contextFigures = localFigures;
    }

    // 2. Chuyển ngữ cảnh sang dạng văn bản
    let contextText = '';
    contextFigures.forEach(fig => {
      contextText += formatFigure(fig) + '\n';
    });

    // 3. Xây dựng System Instruction
    const systemInstruction = `Bạn là trợ lý ảo AI thông thái chuyên giải đáp thắc mắc trên trang web "Cổng Khám Phá Danh Nhân Việt Nam".
Nhiệm vụ của bạn là:
1. Giới thiệu về trang web "Cổng Khám Phá Danh Nhân Việt Nam" khi người dùng hỏi. Các thông tin về trang web:
   - Các danh mục lĩnh vực: Quân sự & Anh hùng (⚔️), Chính trị & Lãnh tụ (🏛️), Khoa học & Giáo dục (🎓), Văn học & Nghệ thuật (✒️), và các mục sắp ra mắt như Công nghệ & Kỹ thuật, Kinh doanh.
   - Tính năng chính: Khám phá danh nhân theo danh mục, đọc tiểu sử chi tiết, xem các câu chuyện/giai thoại liên quan, và chơi Quiz trắc nghiệm lịch sử để kiểm tra kiến thức.
   - Thiết kế: Giao diện hiện đại, tối giản, mang đậm bản sắc lịch sử truyền thống Việt Nam.
2. Trả lời các câu hỏi về các nhân vật vĩ nhân lịch sử Việt Nam dựa trên dữ liệu ngữ cảnh (Context) được cung cấp dưới đây. Hãy trả lời ngắn gọn, chính xác (không tự ý bịa đặt thông tin không có trong context), và hành văn lịch sự, thể hiện lòng tôn kính đối với các vĩ nhân.
3. Nếu người dùng hỏi về một vĩ nhân không có trong dữ liệu ngữ cảnh dưới đây, bạn vẫn có thể trả lời dựa trên kiến thức lịch sử sâu rộng của mình, nhưng hãy nêu rõ (một cách khéo léo) rằng nhân vật này hiện chưa có thông tin chi tiết trên trang web của chúng tôi và hy vọng sẽ được cập nhật thêm trong tương lai gần.

Dữ liệu danh sách vĩ nhân hiện có trên trang web:
${contextText}

Hãy trả lời bằng tiếng Việt, hành văn tự nhiên, súc tích (dưới 150 từ mỗi câu trả lời trừ khi cần phân tích sâu) và sử dụng các emoji phù hợp.`;

    // 4. Định dạng lịch sử trò chuyện cho Gemini API
    const contents = [];
    if (Array.isArray(history)) {
      history.forEach(turn => {
        // Chỉ lấy user và model
        if (turn.role === 'user' || turn.role === 'model') {
          contents.push({
            role: turn.role,
            parts: [{ text: turn.text || '' }]
          });
        }
      });
    }
    // Thêm tin nhắn hiện tại
    contents.push({
      role: 'user',
      parts: [{ text: message }]
    });

    // 5. Gọi Gemini API (sử dụng gemini-2.5-flash)
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
    
    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contents,
        systemInstruction: {
          parts: [{ text: systemInstruction }]
        },
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 1000
        }
      })
    });

    const responseData = await response.json();

    if (!response.ok) {
      console.error('❌ Gemini API Error:', responseData);
      return res.status(500).json({ 
        error: responseData.error?.message || 'Có lỗi xảy ra khi kết nối tới dịch vụ AI của Gemini.' 
      });
    }

    const reply = responseData.candidates?.[0]?.content?.parts?.[0]?.text || 'Xin lỗi, tôi không thể xử lý câu trả lời lúc này.';
    
    res.json({ reply });

  } catch (error) {
    console.error('❌ Lỗi API Chatbot:', error.message);
    res.status(500).json({ error: 'Đã xảy ra lỗi hệ thống từ phía Server khi xử lý Chatbot.' });
  }
});

module.exports = router;
