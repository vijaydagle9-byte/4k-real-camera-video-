import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'aperture-pro' });
  });

  // Analyze live viewfinder frame for cinematography direction & calibrated camera settings
  app.post('/api/ai/analyze-frame', async (req, res) => {
    try {
      const { imageBase64, mimeType, currentSettings } = req.body ?? {};
      if (typeof imageBase64 !== 'string' || imageBase64.length < 32) {
        res.status(400).json({ error: 'A valid base64 viewfinder frame is required.' });
        return;
      }

      const safeMime =
        mimeType === 'image/png' || mimeType === 'image/webp' ? mimeType : 'image/jpeg';

      const ai = getAiClient();
      const prompt = `You are a master Hollywood Director of Photography and DI Colorist reviewing a live 4K cinema camera viewfinder frame.
Current camera rig settings: ${JSON.stringify(currentSettings ?? {})}.

Analyze the frame's lighting, dynamic range, color balance, depth separation, and subject composition.
Return a calibrated cinema camera & color grading setup that elevates this specific shot into theatrical 4K cinema quality.
Keep prose concise, practical, and specific to what is actually visible in the frame.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: [
          {
            type: 'image',
            mime_type: safeMime,
            data: imageBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        system_instruction:
          'You are an expert cinematographer and colorist. Always return strictly valid JSON matching the requested schema.',
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              shotTitle: { type: 'string', description: 'Short 3-5 word cinematic slate title.' },
              sceneSummary: {
                type: 'string',
                description: 'One-sentence description of the lighting mood and subject.',
              },
              lightingAssessment: {
                type: 'string',
                description: 'Concise analysis of key light, shadows, and dynamic range.',
              },
              compositionNotes: {
                type: 'string',
                description: 'Practical framing, focus plane, or focal length suggestion.',
              },
              recommendedSettings: {
                type: 'object',
                properties: {
                  iso: { type: 'number' },
                  shutterSpeed: { type: 'string' },
                  aperture: { type: 'number' },
                  kelvin: { type: 'number' },
                  anamorphicRatio: {
                    type: 'string',
                    enum: ['off', '1.33x', '1.55x', '1.8x'],
                  },
                  anamorphicFlare: {
                    type: 'string',
                    enum: ['none', 'cobalt', 'amber', 'gold'],
                  },
                  baseLut: {
                    type: 'string',
                    enum: [
                      'natural',
                      'vision3_500t',
                      'arri_logc4',
                      'teal_amber',
                      'eterna_250d',
                      'noir_silver',
                      'bleach_bypass',
                      'golden_cine',
                    ],
                  },
                  exposure: { type: 'number' },
                  contrast: { type: 'number' },
                  highlights: { type: 'number' },
                  shadows: { type: 'number' },
                  saturation: { type: 'number' },
                  tint: { type: 'number' },
                  grain: { type: 'number' },
                  halation: { type: 'number' },
                  vignette: { type: 'number' },
                },
                required: [
                  'iso',
                  'shutterSpeed',
                  'aperture',
                  'kelvin',
                  'anamorphicRatio',
                  'anamorphicFlare',
                  'baseLut',
                  'exposure',
                  'contrast',
                  'highlights',
                  'shadows',
                  'saturation',
                  'tint',
                  'grain',
                  'halation',
                  'vignette',
                ],
              },
            },
            required: [
              'shotTitle',
              'sceneSummary',
              'lightingAssessment',
              'compositionNotes',
              'recommendedSettings',
            ],
          },
        },
        store: false,
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: 'Empty response from AI cinematography engine.' });
        return;
      }

      const parsed = JSON.parse(raw);
      const rec = parsed.recommendedSettings ?? {};
      const validLuts = new Set([
        'natural',
        'vision3_500t',
        'arri_logc4',
        'teal_amber',
        'eterna_250d',
        'noir_silver',
        'bleach_bypass',
        'golden_cine',
      ]);
      const validRatios = new Set(['off', '1.33x', '1.55x', '1.8x']);
      const validFlares = new Set(['none', 'cobalt', 'amber', 'gold']);

      res.json({
        shotTitle: String(parsed.shotTitle || 'Untitled Cinema Slate').slice(0, 80),
        sceneSummary: String(parsed.sceneSummary || '').slice(0, 260),
        lightingAssessment: String(parsed.lightingAssessment || '').slice(0, 260),
        compositionNotes: String(parsed.compositionNotes || '').slice(0, 260),
        recommendedSettings: {
          iso: clamp(rec.iso, 50, 6400, 400),
          shutterSpeed: String(rec.shutterSpeed || '1/48').slice(0, 16),
          aperture: clamp(rec.aperture, 1.2, 16, 1.8),
          kelvin: clamp(rec.kelvin, 2500, 9500, 5400),
          anamorphicRatio: validRatios.has(rec.anamorphicRatio) ? rec.anamorphicRatio : '1.55x',
          anamorphicFlare: validFlares.has(rec.anamorphicFlare) ? rec.anamorphicFlare : 'cobalt',
          baseLut: validLuts.has(rec.baseLut) ? rec.baseLut : 'arri_logc4',
          exposure: clamp(rec.exposure, -2.5, 2.5, 0),
          contrast: clamp(rec.contrast, -50, 70, 14),
          highlights: clamp(rec.highlights, -60, 60, -10),
          shadows: clamp(rec.shadows, -60, 60, 10),
          saturation: clamp(rec.saturation, -80, 60, 6),
          tint: clamp(rec.tint, -40, 40, 0),
          grain: clamp(rec.grain, 0, 70, 18),
          halation: clamp(rec.halation, 0, 80, 22),
          vignette: clamp(rec.vignette, 0, 70, 24),
        },
      });
    } catch (error) {
      console.error('AI frame analysis error:', error);
      const message = error instanceof Error ? error.message : 'Failed to analyze viewfinder frame.';
      res.status(500).json({ error: message });
    }
  });

  // Prompt-to-LUT Film Look Generator
  app.post('/api/ai/generate-grade', async (req, res) => {
    try {
      const { lookPrompt, imageBase64, mimeType } = req.body ?? {};
      if (typeof lookPrompt !== 'string' || lookPrompt.trim().length < 2) {
        res.status(400).json({ error: 'Please enter a film look or color grading direction.' });
        return;
      }

      const ai = getAiClient();
      const safeMime =
        mimeType === 'image/png' || mimeType === 'image/webp' ? mimeType : 'image/jpeg';

      const inputBlocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [];

      if (typeof imageBase64 === 'string' && imageBase64.length > 32) {
        inputBlocks.push({
          type: 'image',
          mime_type: safeMime,
          data: imageBase64,
        });
      }

      inputBlocks.push({
        type: 'text',
        text: `Design a professional cinema color grading preset and anamorphic styling recipe for this look direction: "${lookPrompt.trim().slice(0, 300)}".
Return calibrated shader parameters ready for real-time 4K LUT grading.`,
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: inputBlocks,
        system_instruction:
          'You are a senior finishing colorist at a cinema post-production house. Produce faithful, tasteful film-grade LUT parameters in strict JSON.',
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Evocative 2-4 word film stock or preset name.' },
              description: {
                type: 'string',
                description: 'Concise 1-sentence description of the color palette and film texture.',
              },
              baseLut: {
                type: 'string',
                enum: [
                  'natural',
                  'vision3_500t',
                  'arri_logc4',
                  'teal_amber',
                  'eterna_250d',
                  'noir_silver',
                  'bleach_bypass',
                  'golden_cine',
                ],
              },
              exposure: { type: 'number' },
              contrast: { type: 'number' },
              highlights: { type: 'number' },
              shadows: { type: 'number' },
              saturation: { type: 'number' },
              temperature: { type: 'number' },
              tint: { type: 'number' },
              grain: { type: 'number' },
              halation: { type: 'number' },
              vignette: { type: 'number' },
              anamorphicFlare: {
                type: 'string',
                enum: ['none', 'cobalt', 'amber', 'gold'],
              },
            },
            required: [
              'name',
              'description',
              'baseLut',
              'exposure',
              'contrast',
              'highlights',
              'shadows',
              'saturation',
              'temperature',
              'tint',
              'grain',
              'halation',
              'vignette',
              'anamorphicFlare',
            ],
          },
        },
        store: false,
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: 'Empty response from AI colorist.' });
        return;
      }

      const parsed = JSON.parse(raw);
      const validLuts = new Set([
        'natural',
        'vision3_500t',
        'arri_logc4',
        'teal_amber',
        'eterna_250d',
        'noir_silver',
        'bleach_bypass',
        'golden_cine',
      ]);
      const validFlares = new Set(['none', 'cobalt', 'amber', 'gold']);

      res.json({
        name: String(parsed.name || 'Custom Cinema LUT').slice(0, 60),
        description: String(parsed.description || 'AI-calibrated cinema color grade.').slice(0, 220),
        baseLut: validLuts.has(parsed.baseLut) ? parsed.baseLut : 'vision3_500t',
        exposure: clamp(parsed.exposure, -2.5, 2.5, 0),
        contrast: clamp(parsed.contrast, -80, 80, 16),
        highlights: clamp(parsed.highlights, -80, 80, -8),
        shadows: clamp(parsed.shadows, -80, 80, 8),
        saturation: clamp(parsed.saturation, -100, 80, 8),
        temperature: clamp(parsed.temperature, 2500, 9500, 5400),
        tint: clamp(parsed.tint, -50, 50, 0),
        grain: clamp(parsed.grain, 0, 100, 20),
        halation: clamp(parsed.halation, 0, 100, 24),
        vignette: clamp(parsed.vignette, 0, 100, 26),
        anamorphicFlare: validFlares.has(parsed.anamorphicFlare) ? parsed.anamorphicFlare : 'cobalt',
      });
    } catch (error) {
      console.error('AI grade generation error:', error);
      const message = error instanceof Error ? error.message : 'Failed to generate color grade.';
      res.status(500).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Aperture Pro server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Aperture Pro server:', err);
  process.exit(1);
});
