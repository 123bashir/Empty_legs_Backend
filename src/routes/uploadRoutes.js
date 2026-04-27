import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { protect, adminOnly } from '../middleware/authMiddleware.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const router = express.Router();

// Ensure upload directory exists
const UPLOAD_DIR = path.resolve(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// Upload endpoint for Base64 images
router.post('/image', protect, async (req, res) => {
  try {
    const { image, folder } = req.body;
    
    if (!image) {
      return res.status(400).json({ success: false, message: 'No image data provided' });
    }

    // Handle base64 string
    const matches = image.match(/^data:image\/([A-Za-z-+/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      return res.status(400).json({ success: false, message: 'Invalid base64 image data' });
    }

    const type = matches[1];
    const buffer = Buffer.from(matches[2], 'base64');
    const extension = type === 'jpeg' ? 'jpg' : type;
    const fileName = `${Date.now()}-${Math.round(Math.random() * 1E9)}.${extension}`;
    
    // Determine subdirectory
    const subFolder = folder || 'general';
    const finalDir = path.join(UPLOAD_DIR, subFolder);
    
    if (!fs.existsSync(finalDir)) {
      fs.mkdirSync(finalDir, { recursive: true });
    }

    const filePath = path.join(finalDir, fileName);
    fs.writeFileSync(filePath, buffer);

    // Return the URL to access the file
    const imageUrl = `/uploads/${subFolder}/${fileName}`;
    
    res.json({
      success: true,
      imageUrl: imageUrl,
      message: 'Image uploaded successfully'
    });
  } catch (error) {
    console.error('Upload Error:', error.message);
    res.status(500).json({ success: false, message: 'Internal server error during upload' });
  }
});

export default router;
