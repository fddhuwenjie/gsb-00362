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

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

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
    const { diagram } = req.body;

    if (!diagram) {
      return res.status(400).json({
        success: false,
        error: 'Diagram data is required',
      });
    }

    const diagrams = readJSONFile(DIAGRAMS_FILE);
    const id = diagram.id || nanoid(12);
    const savedAt = new Date().toISOString();

    diagrams[id] = {
      ...diagram,
      id,
      savedAt,
    };

    writeJSONFile(DIAGRAMS_FILE, diagrams);

    res.json({
      success: true,
      id,
      savedAt,
    });
  } catch (error) {
    console.error('Save diagram error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to save diagram',
    });
  }
});

router.get('/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const diagrams = readJSONFile(DIAGRAMS_FILE);
    const diagram = diagrams[id];

    if (!diagram) {
      return res.status(404).json({
        success: false,
        error: 'Diagram not found',
      });
    }

    res.json({
      success: true,
      diagram,
    });
  } catch (error) {
    console.error('Load diagram error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to load diagram',
    });
  }
});

router.get('/', (req: Request, res: Response) => {
  try {
    const diagrams = readJSONFile(DIAGRAMS_FILE);
    const diagramList = Object.values(diagrams)
      .sort((a: any, b: any) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime())
      .map((d: any) => ({
        id: d.id,
        title: d.title,
        mode: d.mode,
        savedAt: d.savedAt,
        nodeCount: d.nodes?.length || 0,
        lineCount: d.lines?.length || 0,
      }));

    res.json({
      success: true,
      diagrams: diagramList,
    });
  } catch (error) {
    console.error('List diagrams error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to list diagrams',
    });
  }
});

router.delete('/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const diagrams = readJSONFile(DIAGRAMS_FILE);

    if (!diagrams[id]) {
      return res.status(404).json({
        success: false,
        error: 'Diagram not found',
      });
    }

    delete diagrams[id];
    writeJSONFile(DIAGRAMS_FILE, diagrams);

    const shares = readJSONFile(SHARES_FILE);
    Object.keys(shares).forEach((shareId) => {
      if (shares[shareId].diagramId === id) {
        delete shares[shareId];
      }
    });
    writeJSONFile(SHARES_FILE, shares);

    res.json({
      success: true,
    });
  } catch (error) {
    console.error('Delete diagram error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete diagram',
    });
  }
});

export default router;
