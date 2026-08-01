import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { nanoid } from 'nanoid';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DIAGRAMS_FILE = path.join(DATA_DIR, 'diagrams.json');
const SHARES_FILE = path.join(DATA_DIR, 'shares.json');

const readJSONFile = (filePath: string) => {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(content);
  } catch {
    return {};
  }
};

const writeJSONFile = (filePath: string, data: any) => {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
};

const router = express.Router();

router.post('/', (req: Request, res: Response) => {
  try {
    const { diagramId, expiresIn } = req.body;

    if (!diagramId) {
      return res.status(400).json({
        success: false,
        error: 'diagramId is required',
      });
    }

    const diagrams = readJSONFile(DIAGRAMS_FILE);
    if (!diagrams[diagramId]) {
      return res.status(404).json({
        success: false,
        error: 'Diagram not found',
      });
    }

    const shares = readJSONFile(SHARES_FILE);
    const id = nanoid(16);
    const createdAt = new Date().toISOString();
    const expiresAt = expiresIn
      ? new Date(Date.now() + expiresIn * 1000).toISOString()
      : null;

    shares[id] = {
      id,
      diagramId,
      createdAt,
      expiresAt,
      views: 0,
    };

    writeJSONFile(SHARES_FILE, shares);

    const shareUrl = `${req.protocol}://${req.get('host')}/share/${id}`;

    res.json({
      success: true,
      id,
      shareUrl,
      createdAt,
      expiresAt,
    });
  } catch (error) {
    console.error('Create share error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create share',
    });
  }
});

router.get('/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const shares = readJSONFile(SHARES_FILE);
    const share = shares[id];

    if (!share) {
      return res.status(404).json({
        success: false,
        error: 'Share not found',
      });
    }

    if (share.expiresAt && new Date(share.expiresAt) < new Date()) {
      delete shares[id];
      writeJSONFile(SHARES_FILE, shares);
      return res.status(404).json({
        success: false,
        error: 'Share has expired',
      });
    }

    const diagrams = readJSONFile(DIAGRAMS_FILE);
    const diagram = diagrams[share.diagramId];

    if (!diagram) {
      return res.status(404).json({
        success: false,
        error: 'Diagram not found',
      });
    }

    share.views += 1;
    shares[id] = share;
    writeJSONFile(SHARES_FILE, shares);

    res.json({
      success: true,
      diagram,
      share: {
        id: share.id,
        views: share.views,
        createdAt: share.createdAt,
        expiresAt: share.expiresAt,
      },
    });
  } catch (error) {
    console.error('Get share error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get share',
    });
  }
});

router.delete('/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const shares = readJSONFile(SHARES_FILE);

    if (!shares[id]) {
      return res.status(404).json({
        success: false,
        error: 'Share not found',
      });
    }

    delete shares[id];
    writeJSONFile(SHARES_FILE, shares);

    res.json({
      success: true,
    });
  } catch (error) {
    console.error('Delete share error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete share',
    });
  }
});

export default router;
