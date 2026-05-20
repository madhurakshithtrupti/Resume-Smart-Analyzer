const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const pdfParse = require('pdf-parse');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
        const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
        cb(null, unique + path.extname(file.originalname));
    }
});
const upload = multer({ storage });

app.get('/', (req, res) => res.json({ status: 'ok' }));

app.post('/upload', upload.single('resume'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        console.log('File received:', req.file.originalname);

        const filePath = req.file.path;
        const dataBuffer = fs.readFileSync(filePath);
        const pdfData = await pdfParse(dataBuffer);

        // Improved analysis: keyword weighting and per-section scores
        const analyzeText = (text) => {
            const lowered = text.toLowerCase();
            const words = lowered.split(/\W+/).filter(Boolean);

            const keywords = {
                experience: ['experience','worked','company','role','responsible','years','internship','employment'],
                education: ['education','degree','bachelor','master','bs','ms','phd','university','college','school'],
                skills: ['skills','javascript','python','react','node','sql','aws','docker','kubernetes','java','c++','c#','typescript'],
                projects: ['projects','project','github','portfolio','demo'],
                summary: ['summary','profile','objective','overview'],
            };

            const sections = {
                email: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text),
                phone: /(?:\+?\d{1,3})?[\s.-]?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}/.test(text),
                name: false // will try heuristics below
            };

            // Heuristic: if the first non-empty line has 2-3 capitalized words, treat as name
            const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
            if (lines.length > 0) {
                const first = lines[0];
                const capWords = first.split(/\s+/).filter(w => /^[A-Z][a-z]/.test(w));
                sections.name = capWords.length >= 2 && capWords.length <= 4;
            }

            // compute keyword-match based scores
            const scores = {};
            let scoreSum = 0;
            let scoreCount = 0;

            Object.entries(keywords).forEach(([section, keys]) => {
                let matches = 0;
                keys.forEach(k => {
                    if (lowered.includes(k)) matches++;
                });
                const score = Math.round((matches / keys.length) * 100);
                scores[section] = score;
                scoreSum += score;
                scoreCount++;
            });

            // include presence checks as binary scores
            scores.email = sections.email ? 100 : 0;
            scores.phone = sections.phone ? 100 : 0;
            scores.name = sections.name ? 100 : 0;
            scoreSum += scores.email + scores.phone + scores.name;
            scoreCount += 3;

            const accuracy = Math.round(scoreSum / scoreCount);
            const found = Object.values(scores).filter(s => s > 0).length;
            const total = Object.keys(scores).length;

            return { sections: Object.fromEntries(Object.entries(scores).map(([k,v]) => [k, v>0])), scores, total, found, accuracy };
        };

        const analysis = analyzeText(pdfData.text || '');

        res.json({ text: pdfData.text, analysis });
    } catch (error) {
        console.error('Backend error:', error);
        res.status(500).json({ error: 'Error processing file' });
    }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server listening on ${PORT}`));