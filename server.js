const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

// Cấu hình CORS mở cho môi trường phát triển
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Cho phép parse dữ liệu JSON từ body request
app.use(express.json());

// API kiểm tra trạng thái hoạt động của server
app.get('/api/status', (req, res) => {
  res.json({
    status: 'success',
    message: 'Backend server Node.js + Express đang chạy mượt mà!',
    timestamp: new Date(),
    environment: process.env.NODE_ENV || 'development'
  });
});

// API giả lập danh sách sách để hiển thị thử nghiệm trên Frontend
app.get('/api/books', (req, res) => {
  res.json([
    { 
      id: 1, 
      title: 'Đắc Nhân Tâm', 
      author: 'Dale Carnegie', 
      category: 'Kỹ năng sống', 
      rating: 4.8, 
      coverUrl: 'https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&q=80&w=400',
      description: 'Quyển sách kinh điển về nghệ thuật ứng xử và giao tiếp thu phục lòng người.'
    },
    { 
      id: 2, 
      title: 'Nhà Giả Kim', 
      author: 'Paulo Coelho', 
      category: 'Tiểu thuyết', 
      rating: 4.7, 
      coverUrl: 'https://images.unsplash.com/photo-1543002588-bfa74002ed7e?auto=format&fit=crop&q=80&w=400',
      description: 'Hành trình theo đuổi vận mệnh của cậu bé chăn cừu Santiago gửi gắm nhiều triết lý sâu sắc.'
    },
    { 
      id: 3, 
      title: 'Tôi Thấy Hoa Vàng Trên Cỏ Xanh', 
      author: 'Nguyễn Nhật Ánh', 
      category: 'Truyện dài', 
      rating: 4.9, 
      coverUrl: 'https://images.unsplash.com/photo-1589829085413-56de8ae18c73?auto=format&fit=crop&q=80&w=400',
      description: 'Bức tranh tuổi thơ nghèo khó nhưng đong đầy tình cảm, hồi ức tại một làng quê nghèo.'
    },
    { 
      id: 4, 
      title: 'Sapiens: Lược Sử Loài Người', 
      author: 'Yuval Noah Harari', 
      category: 'Khoa học lịch sử', 
      rating: 4.6, 
      coverUrl: 'https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&q=80&w=400',
      description: 'Lược dịch chặng đường tiến hóa ngoạn mục của loài người từ thời kỳ đồ đá cho đến hiện đại.'
    }
  ]);
});

// Middleware xử lý lỗi tập trung (Error handling middleware)
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    status: 'error',
    message: 'Đã xảy ra lỗi hệ thống từ phía Server!'
  });
});

// Khởi chạy server lắng nghe kết nối
app.listen(PORT, () => {
  console.log(`=============================================`);
  console.log(`🚀 Server đang khởi chạy thành công tại Port: ${PORT}`);
  console.log(`👉 API Status: http://localhost:${PORT}/api/status`);
  console.log(`👉 API Books:  http://localhost:${PORT}/api/books`);
  console.log(`=============================================`);
});
