import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  DomainError,
  buildNewTrip,
  sanitizeString,
  toTripSummary,
  tripMutators,
} from './src/shared/mutators.ts';
import { buildInitialSeedTrips } from './src/shared/seedData.ts';
import type { Trip } from './src/shared/types.ts';
import {
  createTripRecord,
  getTripById,
  getTripByJoinCode,
  mutateTrip,
  readAllTrips,
} from './src/server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const DEMO_TRIP_ID = 'trip_amalfi_2026';

// SSE subscribers keyed by tripId
const sseClients = new Map<string, Set<Response>>();

function broadcastTripUpdate(trip: Trip): void {
  const clients = sseClients.get(trip.id);
  if (!clients || clients.size === 0) return;
  const payload = `event: trip_updated\ndata: ${JSON.stringify(trip)}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

function getActorId(req: Request): string {
  const headerId = req.header('x-member-id');
  const bodyId =
    req.body && typeof req.body.actorMemberId === 'string' ? req.body.actorMemberId : undefined;
  return (headerId || bodyId || '').trim();
}

function handleRouteError(res: Response, err: unknown, latestTrip?: Trip | null): void {
  if (err instanceof DomainError) {
    res.status(err.status).json({
      error: err.message,
      ...(err.latestTrip || latestTrip ? { trip: err.latestTrip ?? latestTrip } : {}),
    });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error';
  if (message.startsWith('NOT_FOUND:')) {
    res.status(404).json({ error: message.slice('NOT_FOUND:'.length) });
    return;
  }
  if (message.startsWith('FORBIDDEN:')) {
    res.status(403).json({ error: message.slice('FORBIDDEN:'.length) });
    return;
  }
  if (message.startsWith('CONFLICT:')) {
    res.status(409).json({
      error: message.slice('CONFLICT:'.length),
      trip: latestTrip ?? undefined,
    });
    return;
  }
  if (message.startsWith('BAD_REQUEST:')) {
    res.status(400).json({ error: message.slice('BAD_REQUEST:'.length) });
    return;
  }
  console.error('API error:', err);
  res.status(500).json({ error: 'Internal server error' });
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Scoped trip listing: only returns trips matching saved ids or owner/member userId
  app.get('/api/trips', async (req, res) => {
    try {
      const idsRaw = typeof req.query.ids === 'string' ? req.query.ids : '';
      const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
      const idSet = new Set(
        idsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );

      if (idSet.size === 0 && !userId) {
        res.json({ trips: [] });
        return;
      }

      const all = await readAllTrips();
      const filtered = all.filter((trip) => {
        if (idSet.has(trip.id)) return true;
        if (userId) {
          if (trip.ownerId === userId) return true;
          if (Array.isArray(trip.memberUserIds) && trip.memberUserIds.includes(userId)) {
            return true;
          }
        }
        return false;
      });
      res.json({ trips: filtered });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Explicit on-demand demo trip loader
  app.post('/api/trips/demo', async (_req, res) => {
    try {
      let demo = await getTripById(DEMO_TRIP_ID);
      if (!demo) {
        const seed = buildInitialSeedTrips().find((t) => t.id === DEMO_TRIP_ID);
        if (!seed) {
          res.status(404).json({ error: 'Demo trip template not found.' });
          return;
        }
        demo = await createTripRecord(seed);
      }
      res.json({ trip: demo });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/trips/code/:joinCode', async (req, res) => {
    try {
      const code = sanitizeString(req.params.joinCode, 20);
      if (!code) {
        res.status(400).json({ error: 'Join code is required.' });
        return;
      }
      const trip = await getTripByJoinCode(code);
      if (!trip) {
        res.status(404).json({ error: 'No trip found matching that join code.' });
        return;
      }
      res.json({ trip: toTripSummary(trip) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/trips/:id', async (req, res) => {
    try {
      const trip = await getTripById(req.params.id);
      if (!trip) {
        res.status(404).json({ error: 'Trip not found.' });
        return;
      }
      res.json({ trip });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/trips/:id/stream', async (req, res) => {
    const tripId = req.params.id;
    const trip = await getTripById(tripId);
    if (!trip) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let set = sseClients.get(tripId);
    if (!set) {
      set = new Set();
      sseClients.set(tripId, set);
    }
    set.add(res);

    res.write(`event: connected\ndata: ${JSON.stringify({ version: trip.version })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      set?.delete(res);
    });
  });

  app.post('/api/trips', async (req, res) => {
    try {
      const { trip, memberId } = buildNewTrip({
        name: req.body.name,
        origin: req.body.origin,
        destination: req.body.destination,
        startDate: req.body.startDate,
        endDate: req.body.endDate,
        baseCurrency: req.body.baseCurrency,
        adminName: req.body.adminName,
        initialTravelMode: req.body.initialTravelMode,
        ownerUserId: typeof req.body.ownerUserId === 'string' ? req.body.ownerUserId : null,
      });

      const created = await createTripRecord(trip);
      res.status(201).json({ trip: created, memberId });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/trips/join', async (req, res) => {
    try {
      const joinCode = sanitizeString(req.body.joinCode, 20).toUpperCase();
      if (!joinCode) {
        res.status(400).json({ error: 'Join code is required.' });
        return;
      }

      const target = await getTripByJoinCode(joinCode);
      if (!target) {
        res.status(404).json({ error: 'No trip found matching that join code.' });
        return;
      }

      let assignedMemberId = '';
      const updated = await mutateTrip(target.id, (trip) => {
        const result = tripMutators.join(trip, {
          name: req.body.name,
          joinedAt: req.body.joinedAt,
          userId: typeof req.body.userId === 'string' ? req.body.userId : null,
        });
        assignedMemberId = result.memberId;
        return result.trip;
      });

      broadcastTripUpdate(updated);
      res.json({ trip: updated, memberId: assignedMemberId });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/trips/:id/settings', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.updateSettings(trip, actorId, req.body)
      );
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      const latest = await getTripById(req.params.id).catch(() => null);
      handleRouteError(res, err, latest);
    }
  });

  app.patch('/api/trips/:id/currency', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.changeCurrency(trip, actorId, req.body)
      );
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      const latest = await getTripById(req.params.id).catch(() => null);
      handleRouteError(res, err, latest);
    }
  });

  app.post('/api/trips/:id/close', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.close(trip, actorId, req.body?.expectedVersion)
      );
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/trips/:id/reopen', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.reopen(trip, actorId, req.body?.expectedVersion)
      );
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/trips/:id/members', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.addMember(trip, actorId, req.body)
      );
      broadcastTripUpdate(updated);
      res.status(201).json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/trips/:id/members/:memberId', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.updateMember(trip, actorId, req.params.memberId, req.body)
      );
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/trips/:id/stops', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.addStop(trip, actorId, req.body)
      );
      broadcastTripUpdate(updated);
      res.status(201).json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/trips/:id/stops/reorder', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.reorderStop(
          trip,
          actorId,
          req.body.stopId,
          req.body.direction,
          req.body.orderedStopIds
        )
      );
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/trips/:id/stops/:stopId', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.updateStop(trip, actorId, req.params.stopId, req.body)
      );
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/trips/:id/stops/:stopId', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.deleteStop(trip, actorId, req.params.stopId)
      );
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/trips/:id/expenses', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.addExpense(trip, actorId, req.body)
      );
      broadcastTripUpdate(updated);
      res.status(201).json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/trips/:id/expenses/:expenseId', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.updateExpense(trip, actorId, req.params.expenseId, req.body)
      );
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      const latest = await getTripById(req.params.id).catch(() => null);
      handleRouteError(res, err, latest);
    }
  });

  app.delete('/api/trips/:id/expenses/:expenseId', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.deleteExpense(trip, actorId, req.params.expenseId)
      );
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/trips/:id/settlements/toggle', async (req, res) => {
    try {
      const actorId = getActorId(req);
      const updated = await mutateTrip(req.params.id, (trip) =>
        tripMutators.toggleSettlement(trip, actorId, req.body.transferKey)
      );
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Optional AI Travel Suggestions (strictly isolated from financial math)
  app.post('/api/suggestions', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'Optional travel suggestions require a Gemini API key in environment secrets. All route and expense tools continue working normally.',
      });
      return;
    }

    try {
      const origin = sanitizeString(req.body.origin, 80);
      const destination = sanitizeString(req.body.destination, 80);
      const currentStops = Array.isArray(req.body.currentStops)
        ? req.body.currentStops.slice(0, 12).map((s: unknown) => sanitizeString(s, 80))
        : [];
      const focus = sanitizeString(req.body.focus, 120) || 'scenic stops, local food, and group activities';

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Suggest 4 practical, memorable intermediate stops, food spots, or group activities along a trip from "${origin}" to "${destination}" (existing stops: ${currentStops.join(', ') || 'none'}). Focus on: ${focus}. Return concise recommendations suitable for adding to an itinerary.`,
        config: {
          systemInstruction:
            'You are a practical group travel route planner. Suggest real, grounded stops, local restaurants, or activities along the route without inventing prices or doing financial math.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                type: { type: Type.STRING },
                description: { type: Type.STRING },
                suggestedMode: { type: Type.STRING },
                estimatedDuration: { type: Type.STRING },
              },
            },
          },
        },
      });

      const raw = (response.text ?? '[]').trim();
      const parsed = JSON.parse(raw);
      res.json({ suggestions: Array.isArray(parsed) ? parsed : [] });
    } catch (err) {
      console.error('Suggestions error:', err);
      res.status(502).json({
        error: 'Could not reach travel suggestion service right now. Try again shortly.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api')) {
        next();
        return;
      }
      try {
        const template = await fs.readFile(path.resolve(process.cwd(), 'index.html'), 'utf-8');
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TripSplit server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
