import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  CURRENCIES,
  EXPENSE_CATEGORIES,
  computeExpenseShares,
  convertExpenseCurrency,
  getDefaultExchangeRate,
} from './src/shared/accounting.ts';
import type {
  CurrencyCode,
  Expense,
  ExpenseCategory,
  MemberRole,
  RouteStop,
  SplitMode,
  TravelMode,
  Trip,
  TripMember,
} from './src/shared/types.ts';
import {
  COVER_IMAGES,
  MEMBER_COLORS,
  createTripRecord,
  getTripById,
  getTripByJoinCode,
  mutateTrip,
  readAllTrips,
} from './src/server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const VALID_TRAVEL_MODES: TravelMode[] = ['car', 'bus', 'train', 'flight', 'bike', 'walk'];

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function generateJoinCode(name: string): string {
  const letters = name
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 3)
    .padEnd(3, 'T');
  const digits = crypto.randomInt(1000, 9999);
  return `${letters}-${digits}`;
}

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

function getActorMember(trip: Trip, req: Request): TripMember | null {
  const headerId = req.header('x-member-id');
  const bodyId =
    req.body && typeof req.body.actorMemberId === 'string' ? req.body.actorMemberId : undefined;
  const actorId = headerId || bodyId;
  if (!actorId) return null;
  return trip.members.find((m) => m.id === actorId) ?? null;
}

function assertAdmin(trip: Trip, req: Request): TripMember {
  const actor = getActorMember(trip, req);
  if (!actor) {
    throw new Error('FORBIDDEN:Acting member identity is required.');
  }
  if (actor.role !== 'admin') {
    throw new Error('FORBIDDEN:Only a Trip Admin can perform this action.');
  }
  return actor;
}

function assertVersionIfProvided(trip: Trip, expectedVersion: unknown): void {
  if (typeof expectedVersion === 'number' && Number.isFinite(expectedVersion)) {
    if (trip.version !== expectedVersion) {
      throw new Error(
        `CONFLICT:This trip was updated by another traveler (your version ${expectedVersion}, latest ${trip.version}). Synced latest data.`
      );
    }
  }
}

function handleRouteError(res: Response, err: unknown, latestTrip?: Trip | null): void {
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

function sanitizeString(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

function sanitizeCoord(input: unknown, min: number, max: number): number | null {
  if (typeof input !== 'number' || !Number.isFinite(input)) return null;
  if (input < min || input > max) return null;
  return input;
}

function sanitizeExactShares(input: unknown): Record<string, number> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: Record<string, number> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (typeof key !== 'string' || !key.trim()) continue;
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0) {
      throw new Error('BAD_REQUEST:Exact shares must be valid non-negative numbers.');
    }
    result[key] = Math.round(num);
  }
  return result;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/trips', async (_req, res) => {
    try {
      const trips = await readAllTrips();
      res.json({ trips });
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
      res.json({
        trip: {
          id: trip.id,
          name: trip.name,
          origin: trip.origin,
          destination: trip.destination,
          startDate: trip.startDate,
          endDate: trip.endDate,
          baseCurrency: trip.baseCurrency,
          joinCode: trip.joinCode,
          memberCount: trip.members.length,
          status: trip.status,
        },
      });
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
      const name = sanitizeString(req.body.name, 100);
      const origin = sanitizeString(req.body.origin, 80);
      const destination = sanitizeString(req.body.destination, 80);
      const startDate = sanitizeString(req.body.startDate, 20);
      const endDate = sanitizeString(req.body.endDate, 20);
      const adminName = sanitizeString(req.body.adminName, 60) || 'Trip Organizer';
      const baseCurrency = sanitizeString(req.body.baseCurrency, 5) as CurrencyCode;
      const initialTravelMode = (
        VALID_TRAVEL_MODES.includes(req.body.initialTravelMode)
          ? req.body.initialTravelMode
          : 'car'
      ) as TravelMode;

      if (!name || !origin || !destination || !startDate || !endDate) {
        throw new Error('BAD_REQUEST:Trip name, origin, destination, and dates are required.');
      }
      if (endDate < startDate) {
        throw new Error('BAD_REQUEST:End date cannot be earlier than start date.');
      }
      if (!CURRENCIES[baseCurrency]) {
        throw new Error('BAD_REQUEST:Unsupported currency code.');
      }

      const adminId = uid('mem');
      const nowIso = new Date().toISOString();
      const startIso = `${startDate}T08:00:00.000Z`;
      const coverIndex = Math.floor(Math.random() * COVER_IMAGES.length);

      const newTrip: Trip = {
        id: uid('trip'),
        name,
        origin,
        destination,
        startDate,
        endDate,
        baseCurrency,
        joinCode: generateJoinCode(name),
        coverImage: COVER_IMAGES[coverIndex],
        status: 'active',
        closedAt: null,
        version: 1,
        updatedAt: nowIso,
        members: [
          {
            id: adminId,
            name: adminName,
            role: 'admin',
            joinedAt: startIso,
            leftAt: null,
            color: MEMBER_COLORS[0],
          },
        ],
        stops: [
          {
            id: uid('stop'),
            name: origin,
            arrivalAt: `${startDate}T09:00`,
            departureAt: `${startDate}T10:30`,
            notes: 'Starting point',
            travelModeToNext: initialTravelMode,
            legDurationText: '',
          },
          {
            id: uid('stop'),
            name: destination,
            arrivalAt: `${endDate}T14:00`,
            departureAt: `${endDate}T18:00`,
            notes: 'Final destination',
            travelModeToNext: null,
            legDurationText: '',
          },
        ],
        expenses: [],
        settledTransfers: {},
      };

      const created = await createTripRecord(newTrip);
      res.status(201).json({ trip: created, memberId: adminId });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/trips/join', async (req, res) => {
    try {
      const joinCode = sanitizeString(req.body.joinCode, 20);
      const memberName = sanitizeString(req.body.name, 60);
      const joinedAtRaw = sanitizeString(req.body.joinedAt, 40);

      if (!joinCode || !memberName) {
        throw new Error('BAD_REQUEST:Join code and your name are required.');
      }

      const target = await getTripByJoinCode(joinCode);
      if (!target) {
        throw new Error('NOT_FOUND:No trip matches that invite code.');
      }

      const joinedAt =
        joinedAtRaw && !Number.isNaN(Date.parse(joinedAtRaw))
          ? new Date(joinedAtRaw).toISOString()
          : new Date().toISOString();

      let assignedMemberId = '';

      const updated = await mutateTrip(target.id, (trip) => {
        const existing = trip.members.find(
          (m) => m.name.toLowerCase() === memberName.toLowerCase()
        );
        if (existing) {
          assignedMemberId = existing.id;
          return trip;
        }
        if (trip.status === 'closed') {
          throw new Error('BAD_REQUEST:This trip is already closed for new members.');
        }

        assignedMemberId = uid('mem');
        const color = MEMBER_COLORS[trip.members.length % MEMBER_COLORS.length];
        trip.members.push({
          id: assignedMemberId,
          name: memberName,
          role: 'member',
          joinedAt,
          leftAt: null,
          color,
        });
        return trip;
      });

      broadcastTripUpdate(updated);
      res.json({ trip: updated, memberId: assignedMemberId });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/trips/:id/settings', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        assertAdmin(trip, req);
        assertVersionIfProvided(trip, req.body.expectedVersion);

        const name = sanitizeString(req.body.name, 100);
        const origin = sanitizeString(req.body.origin, 80);
        const destination = sanitizeString(req.body.destination, 80);
        const startDate = sanitizeString(req.body.startDate, 20);
        const endDate = sanitizeString(req.body.endDate, 20);
        const baseCurrency = sanitizeString(req.body.baseCurrency, 5) as CurrencyCode;

        if (name) trip.name = name;
        if (origin) trip.origin = origin;
        if (destination) trip.destination = destination;
        if (startDate) trip.startDate = startDate;
        if (endDate) trip.endDate = endDate;
        if (trip.endDate < trip.startDate) {
          throw new Error('BAD_REQUEST:End date cannot be earlier than start date.');
        }
        if (baseCurrency && CURRENCIES[baseCurrency]) trip.baseCurrency = baseCurrency;

        return trip;
      });

      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      const latest = await getTripById(req.params.id).catch(() => null);
      handleRouteError(res, err, latest);
    }
  });

  app.patch('/api/trips/:id/currency', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        assertAdmin(trip, req);
        assertVersionIfProvided(trip, req.body.expectedVersion);

        const nextCurrency = sanitizeString(req.body.baseCurrency, 5) as CurrencyCode;
        if (!CURRENCIES[nextCurrency]) {
          throw new Error('BAD_REQUEST:Unsupported currency code.');
        }

        const convertAmounts = req.body.convertAmounts !== false;
        const rawRate = Number(req.body.exchangeRate);
        const oldCurrency = trip.baseCurrency;

        if (nextCurrency !== oldCurrency && convertAmounts) {
          const effectiveRate =
            Number.isFinite(rawRate) && rawRate > 0
              ? rawRate
              : getDefaultExchangeRate(oldCurrency, nextCurrency);
          trip.expenses = trip.expenses.map((exp) =>
            convertExpenseCurrency(exp, oldCurrency, nextCurrency, effectiveRate)
          );
        }

        trip.baseCurrency = nextCurrency;
        return trip;
      });

      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      const latest = await getTripById(req.params.id).catch(() => null);
      handleRouteError(res, err, latest);
    }
  });

  app.post('/api/trips/:id/close', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        assertAdmin(trip, req);
        assertVersionIfProvided(trip, req.body?.expectedVersion);
        trip.status = 'closed';
        trip.closedAt = new Date().toISOString();
        return trip;
      });
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      const latest = await getTripById(req.params.id).catch(() => null);
      handleRouteError(res, err, latest);
    }
  });

  app.post('/api/trips/:id/reopen', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        assertAdmin(trip, req);
        assertVersionIfProvided(trip, req.body?.expectedVersion);
        trip.status = 'active';
        trip.closedAt = null;
        return trip;
      });
      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      const latest = await getTripById(req.params.id).catch(() => null);
      handleRouteError(res, err, latest);
    }
  });

  app.post('/api/trips/:id/members', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        assertAdmin(trip, req);
        if (trip.status === 'closed') {
          throw new Error('BAD_REQUEST:Reopen the trip before adding members.');
        }

        const name = sanitizeString(req.body.name, 60);
        const role: MemberRole = req.body.role === 'admin' ? 'admin' : 'member';
        const joinedAtRaw = sanitizeString(req.body.joinedAt, 40);
        const leftAtRaw = sanitizeString(req.body.leftAt, 40);

        if (!name) {
          throw new Error('BAD_REQUEST:Member name is required.');
        }

        const joinedAt =
          joinedAtRaw && !Number.isNaN(Date.parse(joinedAtRaw))
            ? new Date(joinedAtRaw).toISOString()
            : `${trip.startDate}T08:00:00.000Z`;
        const leftAt =
          leftAtRaw && !Number.isNaN(Date.parse(leftAtRaw))
            ? new Date(leftAtRaw).toISOString()
            : null;

        if (leftAt && Date.parse(leftAt) < Date.parse(joinedAt)) {
          throw new Error('BAD_REQUEST:Departure date cannot be earlier than join date.');
        }

        trip.members.push({
          id: uid('mem'),
          name,
          role,
          joinedAt,
          leftAt,
          color: MEMBER_COLORS[trip.members.length % MEMBER_COLORS.length],
        });

        return trip;
      });

      broadcastTripUpdate(updated);
      res.status(201).json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/trips/:id/members/:memberId', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        assertAdmin(trip, req);
        assertVersionIfProvided(trip, req.body?.expectedVersion);
        const member = trip.members.find((m) => m.id === req.params.memberId);
        if (!member) {
          throw new Error('NOT_FOUND:Member not found.');
        }

        if (typeof req.body.name === 'string' && req.body.name.trim()) {
          member.name = sanitizeString(req.body.name, 60);
        }
        if (req.body.role === 'admin' || req.body.role === 'member') {
          const admins = trip.members.filter((m) => m.role === 'admin');
          if (member.role === 'admin' && req.body.role === 'member' && admins.length <= 1) {
            throw new Error('BAD_REQUEST:Trip must retain at least one Trip Admin.');
          }
          member.role = req.body.role;
        }
        if (typeof req.body.joinedAt === 'string' && !Number.isNaN(Date.parse(req.body.joinedAt))) {
          member.joinedAt = new Date(req.body.joinedAt).toISOString();
        }
        if (req.body.leftAt === null) {
          member.leftAt = null;
        } else if (typeof req.body.leftAt === 'string' && req.body.leftAt.trim()) {
          if (Number.isNaN(Date.parse(req.body.leftAt))) {
            throw new Error('BAD_REQUEST:Invalid exit date.');
          }
          member.leftAt = new Date(req.body.leftAt).toISOString();
        }

        if (member.leftAt && Date.parse(member.leftAt) < Date.parse(member.joinedAt)) {
          throw new Error('BAD_REQUEST:Exit date cannot be earlier than join date.');
        }

        return trip;
      });

      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      const latest = await getTripById(req.params.id).catch(() => null);
      handleRouteError(res, err, latest);
    }
  });

  app.post('/api/trips/:id/stops', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        const actor = getActorMember(trip, req);
        if (!actor) throw new Error('FORBIDDEN:Select a member profile to edit route stops.');

        const name = sanitizeString(req.body.name, 100);
        const arrivalAt = sanitizeString(req.body.arrivalAt, 32) || `${trip.startDate}T12:00`;
        const departureAt = sanitizeString(req.body.departureAt, 32) || `${trip.startDate}T15:00`;
        const notes = sanitizeString(req.body.notes, 300);
        const legDurationText = sanitizeString(req.body.legDurationText, 40);
        const travelModeToNext: TravelMode = VALID_TRAVEL_MODES.includes(req.body.travelModeToNext)
          ? req.body.travelModeToNext
          : 'car';

        if (!name) {
          throw new Error('BAD_REQUEST:Stop name is required.');
        }

        const lat = sanitizeCoord(req.body.lat, -90, 90);
        const lng = sanitizeCoord(req.body.lng, -180, 180);
        const placeId = sanitizeString(req.body.placeId, 160) || null;
        const formattedAddress = sanitizeString(req.body.formattedAddress, 240) || null;

        const newStop: RouteStop = {
          id: uid('stop'),
          name,
          arrivalAt,
          departureAt,
          notes,
          travelModeToNext,
          legDurationText,
          ...(lat !== null && lng !== null ? { lat, lng } : {}),
          ...(placeId ? { placeId } : {}),
          ...(formattedAddress ? { formattedAddress } : {}),
        };

        const insertAtIndex =
          typeof req.body.insertAtIndex === 'number'
            ? Math.max(0, Math.min(trip.stops.length, Math.floor(req.body.insertAtIndex)))
            : trip.stops.length;

        trip.stops.splice(insertAtIndex, 0, newStop);

        // Normalize leg travel modes: every stop except the last must have a mode, last has null
        trip.stops = trip.stops.map((s, idx) => ({
          ...s,
          travelModeToNext:
            idx === trip.stops.length - 1 ? null : s.travelModeToNext ?? 'car',
        }));

        if (trip.stops.length >= 2) {
          trip.origin = trip.stops[0].name;
          trip.destination = trip.stops[trip.stops.length - 1].name;
        }

        return trip;
      });

      broadcastTripUpdate(updated);
      res.status(201).json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/trips/:id/stops/reorder', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        const actor = getActorMember(trip, req);
        if (!actor) throw new Error('FORBIDDEN:Select a member profile to reorder stops.');

        const stopId = sanitizeString(req.body.stopId, 60);
        const direction = req.body.direction;

        if (Array.isArray(req.body.orderedStopIds)) {
          const map = new Map(trip.stops.map((s) => [s.id, s]));
          const nextStops: RouteStop[] = [];
          for (const id of req.body.orderedStopIds) {
            const found = map.get(id);
            if (found) nextStops.push(found);
          }
          if (nextStops.length !== trip.stops.length) {
            throw new Error('BAD_REQUEST:Invalid stop reorder list.');
          }
          trip.stops = nextStops;
        } else if (stopId && (direction === 'up' || direction === 'down')) {
          const idx = trip.stops.findIndex((s) => s.id === stopId);
          if (idx === -1) throw new Error('NOT_FOUND:Stop not found.');
          const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
          if (targetIdx >= 0 && targetIdx < trip.stops.length) {
            const copy = [...trip.stops];
            const [item] = copy.splice(idx, 1);
            copy.splice(targetIdx, 0, item);
            trip.stops = copy;
          }
        }

        trip.stops = trip.stops.map((s, idx) => ({
          ...s,
          travelModeToNext:
            idx === trip.stops.length - 1 ? null : s.travelModeToNext ?? 'car',
        }));

        if (trip.stops.length >= 2) {
          trip.origin = trip.stops[0].name;
          trip.destination = trip.stops[trip.stops.length - 1].name;
        }

        return trip;
      });

      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/trips/:id/stops/:stopId', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        const actor = getActorMember(trip, req);
        if (!actor) throw new Error('FORBIDDEN:Select a member profile to update stops.');
        assertVersionIfProvided(trip, req.body?.expectedVersion);

        const idx = trip.stops.findIndex((s) => s.id === req.params.stopId);
        if (idx === -1) {
          throw new Error('NOT_FOUND:Stop not found.');
        }

        const current = trip.stops[idx];
        const isLast = idx === trip.stops.length - 1;

        const nextLat =
          req.body.lat === null
            ? null
            : req.body.lat !== undefined
              ? sanitizeCoord(req.body.lat, -90, 90)
              : current.lat ?? null;
        const nextLng =
          req.body.lng === null
            ? null
            : req.body.lng !== undefined
              ? sanitizeCoord(req.body.lng, -180, 180)
              : current.lng ?? null;
        const nextPlaceId =
          req.body.placeId === null
            ? null
            : typeof req.body.placeId === 'string'
              ? sanitizeString(req.body.placeId, 160) || null
              : current.placeId ?? null;
        const nextFormattedAddress =
          req.body.formattedAddress === null
            ? null
            : typeof req.body.formattedAddress === 'string'
              ? sanitizeString(req.body.formattedAddress, 240) || null
              : current.formattedAddress ?? null;

        trip.stops[idx] = {
          ...current,
          name:
            typeof req.body.name === 'string' && req.body.name.trim()
              ? sanitizeString(req.body.name, 100)
              : current.name,
          arrivalAt:
            typeof req.body.arrivalAt === 'string'
              ? sanitizeString(req.body.arrivalAt, 32)
              : current.arrivalAt,
          departureAt:
            typeof req.body.departureAt === 'string'
              ? sanitizeString(req.body.departureAt, 32)
              : current.departureAt,
          notes:
            typeof req.body.notes === 'string'
              ? sanitizeString(req.body.notes, 300)
              : current.notes,
          legDurationText:
            typeof req.body.legDurationText === 'string'
              ? sanitizeString(req.body.legDurationText, 40)
              : current.legDurationText,
          travelModeToNext: isLast
            ? null
            : VALID_TRAVEL_MODES.includes(req.body.travelModeToNext)
              ? req.body.travelModeToNext
              : current.travelModeToNext ?? 'car',
          lat: nextLat,
          lng: nextLng,
          placeId: nextPlaceId,
          formattedAddress: nextFormattedAddress,
        };

        if (trip.stops.length >= 2) {
          trip.origin = trip.stops[0].name;
          trip.destination = trip.stops[trip.stops.length - 1].name;
        }

        return trip;
      });

      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      const latest = await getTripById(req.params.id).catch(() => null);
      handleRouteError(res, err, latest);
    }
  });

  app.delete('/api/trips/:id/stops/:stopId', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        const actor = getActorMember(trip, req);
        if (!actor) throw new Error('FORBIDDEN:Select a member profile to remove stops.');

        if (trip.stops.length <= 2) {
          throw new Error('BAD_REQUEST:A route must keep at least an Origin and a Destination.');
        }
        if (!trip.stops.some((s) => s.id === req.params.stopId)) {
          throw new Error('NOT_FOUND:Stop not found.');
        }

        trip.stops = trip.stops
          .filter((s) => s.id !== req.params.stopId)
          .map((s, idx, arr) => ({
            ...s,
            travelModeToNext: idx === arr.length - 1 ? null : s.travelModeToNext ?? 'car',
          }));

        trip.expenses = trip.expenses.map((exp) =>
          exp.stopId === req.params.stopId ? { ...exp, stopId: null } : exp
        );

        if (trip.stops.length >= 2) {
          trip.origin = trip.stops[0].name;
          trip.destination = trip.stops[trip.stops.length - 1].name;
        }

        return trip;
      });

      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/trips/:id/expenses', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        const actor = getActorMember(trip, req);
        if (!actor) throw new Error('FORBIDDEN:Select a member profile to log expenses.');
        if (trip.status === 'closed') {
          throw new Error('BAD_REQUEST:Trip is closed & settled. Reopen it to add expenses.');
        }

        const title = sanitizeString(req.body.title, 120);
        const amountMinor = Math.round(Number(req.body.amountMinor));
        const category: ExpenseCategory = EXPENSE_CATEGORIES.includes(req.body.category)
          ? req.body.category
          : 'Other';
        const occurredAtRaw = sanitizeString(req.body.occurredAt, 40);
        const paidByMemberId = sanitizeString(req.body.paidByMemberId, 60);
        const splitMode: SplitMode = req.body.splitMode === 'exact' ? 'exact' : 'equal';
        const participantIds = Array.isArray(req.body.participantIds)
          ? req.body.participantIds.filter((x: unknown): x is string => typeof x === 'string')
          : [];
        const overriddenMemberIds = Array.isArray(req.body.overriddenMemberIds)
          ? req.body.overriddenMemberIds.filter((x: unknown): x is string => typeof x === 'string')
          : [];
        const exactSharesMinor = sanitizeExactShares(req.body.exactSharesMinor);
        const isUpfront = Boolean(req.body.isUpfront);
        const rawStopId =
          typeof req.body.stopId === 'string' && req.body.stopId.trim() ? req.body.stopId.trim() : null;
        const stopId = rawStopId && trip.stops.some((s) => s.id === rawStopId) ? rawStopId : null;
        const notes = sanitizeString(req.body.notes, 300);

        if (!title) {
          throw new Error('BAD_REQUEST:Expense title is required.');
        }
        if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
          throw new Error('BAD_REQUEST:Expense amount must be greater than zero.');
        }
        if (!trip.members.some((m) => m.id === paidByMemberId)) {
          throw new Error('BAD_REQUEST:Paid by member is invalid.');
        }
        if (!occurredAtRaw || Number.isNaN(Date.parse(occurredAtRaw))) {
          throw new Error('BAD_REQUEST:Valid expense date & time is required.');
        }
        if (overriddenMemberIds.length > 0 && actor.role !== 'admin') {
          throw new Error(
            'FORBIDDEN:Only a Trip Admin can override mid-trip join or exit eligibility rules.'
          );
        }

        const expense: Expense = {
          id: uid('exp'),
          title,
          amountMinor,
          category,
          occurredAt: new Date(occurredAtRaw).toISOString(),
          paidByMemberId,
          splitMode,
          participantIds,
          exactSharesMinor,
          isUpfront,
          overriddenMemberIds,
          stopId,
          notes,
          createdByMemberId: actor.id,
          createdAt: new Date().toISOString(),
        };

        const shareCheck = computeExpenseShares(expense, trip.members);
        if (shareCheck.validationError) {
          throw new Error(`BAD_REQUEST:${shareCheck.validationError}`);
        }

        trip.expenses.unshift(expense);
        return trip;
      });

      broadcastTripUpdate(updated);
      res.status(201).json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/trips/:id/expenses/:expenseId', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        const actor = getActorMember(trip, req);
        if (!actor) throw new Error('FORBIDDEN:Select a member profile to edit expenses.');
        assertVersionIfProvided(trip, req.body?.expectedVersion);
        if (trip.status === 'closed') {
          throw new Error('BAD_REQUEST:Trip is closed. Reopen it to edit expenses.');
        }

        const idx = trip.expenses.findIndex((e) => e.id === req.params.expenseId);
        if (idx === -1) throw new Error('NOT_FOUND:Expense not found.');

        const current = trip.expenses[idx];
        const overriddenMemberIds = Array.isArray(req.body.overriddenMemberIds)
          ? req.body.overriddenMemberIds.filter((x: unknown): x is string => typeof x === 'string')
          : current.overriddenMemberIds;

        if (overriddenMemberIds.length > 0 && actor.role !== 'admin') {
          throw new Error(
            'FORBIDDEN:Only a Trip Admin can override mid-trip join or exit eligibility rules.'
          );
        }

        const rawStopId =
          req.body.stopId === null
            ? null
            : typeof req.body.stopId === 'string' && req.body.stopId.trim()
              ? req.body.stopId.trim()
              : current.stopId;
        const resolvedStopId =
          rawStopId && trip.stops.some((s) => s.id === rawStopId) ? rawStopId : null;

        const nextExpense: Expense = {
          ...current,
          title:
            typeof req.body.title === 'string' && req.body.title.trim()
              ? sanitizeString(req.body.title, 120)
              : current.title,
          amountMinor:
            req.body.amountMinor !== undefined
              ? Math.round(Number(req.body.amountMinor))
              : current.amountMinor,
          category: EXPENSE_CATEGORIES.includes(req.body.category)
            ? req.body.category
            : current.category,
          occurredAt:
            typeof req.body.occurredAt === 'string' && !Number.isNaN(Date.parse(req.body.occurredAt))
              ? new Date(req.body.occurredAt).toISOString()
              : current.occurredAt,
          paidByMemberId:
            typeof req.body.paidByMemberId === 'string' &&
            trip.members.some((m) => m.id === req.body.paidByMemberId)
              ? req.body.paidByMemberId
              : current.paidByMemberId,
          splitMode:
            req.body.splitMode === 'equal' || req.body.splitMode === 'exact'
              ? req.body.splitMode
              : current.splitMode,
          participantIds: Array.isArray(req.body.participantIds)
            ? req.body.participantIds.filter((x: unknown): x is string => typeof x === 'string')
            : current.participantIds,
          exactSharesMinor:
            req.body.exactSharesMinor !== undefined
              ? sanitizeExactShares(req.body.exactSharesMinor)
              : current.exactSharesMinor,
          isUpfront:
            typeof req.body.isUpfront === 'boolean' ? req.body.isUpfront : current.isUpfront,
          overriddenMemberIds,
          stopId: resolvedStopId,
          notes:
            typeof req.body.notes === 'string'
              ? sanitizeString(req.body.notes, 300)
              : current.notes,
        };

        if (!Number.isInteger(nextExpense.amountMinor) || nextExpense.amountMinor <= 0) {
          throw new Error('BAD_REQUEST:Expense amount must be greater than zero.');
        }

        const shareCheck = computeExpenseShares(nextExpense, trip.members);
        if (shareCheck.validationError) {
          throw new Error(`BAD_REQUEST:${shareCheck.validationError}`);
        }

        trip.expenses[idx] = nextExpense;
        return trip;
      });

      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      const latest = await getTripById(req.params.id).catch(() => null);
      handleRouteError(res, err, latest);
    }
  });

  app.delete('/api/trips/:id/expenses/:expenseId', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        const actor = getActorMember(trip, req);
        if (!actor) throw new Error('FORBIDDEN:Select a member profile to delete expenses.');
        if (trip.status === 'closed') {
          throw new Error('BAD_REQUEST:Trip is closed. Reopen it to delete expenses.');
        }

        const existing = trip.expenses.find((e) => e.id === req.params.expenseId);
        if (!existing) throw new Error('NOT_FOUND:Expense not found.');

        if (actor.role !== 'admin' && existing.createdByMemberId !== actor.id) {
          throw new Error('FORBIDDEN:Only the Trip Admin or expense creator can delete this.');
        }

        trip.expenses = trip.expenses.filter((e) => e.id !== req.params.expenseId);
        return trip;
      });

      broadcastTripUpdate(updated);
      res.json({ trip: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/trips/:id/settlements/toggle', async (req, res) => {
    try {
      const updated = await mutateTrip(req.params.id, (trip) => {
        const actor = getActorMember(trip, req);
        if (!actor) throw new Error('FORBIDDEN:Select a member profile to mark transfers.');

        const transferKey = sanitizeString(req.body.transferKey, 140);
        if (!transferKey || !transferKey.includes('->')) {
          throw new Error('BAD_REQUEST:Valid transfer key is required.');
        }

        trip.settledTransfers = trip.settledTransfers ?? {};
        if (trip.settledTransfers[transferKey]) {
          delete trip.settledTransfers[transferKey];
        } else {
          trip.settledTransfers[transferKey] = {
            settledAt: new Date().toISOString(),
            settledByMemberId: actor.id,
          };
        }
        return trip;
      });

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
