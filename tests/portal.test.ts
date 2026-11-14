import assert from 'node:assert/strict';
import test from 'node:test';
import { computeSlots } from '../supabase/functions/_shared/availability.ts';
import { fileExpiry } from '../supabase/functions/_shared/retention.ts';
import { atMinutes, DAY, HOUR, wallTime } from '../supabase/functions/_shared/time.ts';
import {
  defaultBooking,
  defaultRetention,
} from '../supabase/functions/_shared/defaults.ts';
import {
  PortalService,
  validateBooking,
  type Repository,
} from '../supabase/functions/_shared/service.ts';
import { guestNotice, teamNotice } from '../supabase/functions/_shared/notices.ts';
import type {
  Activity,
  Appointment,
  BookingConfig,
  TimeBlock,
  User,
} from '../supabase/functions/_shared/types.ts';
const iso = (key: string, hour: number, minute = 0) =>
  atMinutes(key, hour * 60 + minute).toISOString();
function config() {
  return structuredClone(defaultBooking);
}
const user: User = {
  id: 'client-one',
  role: 'client',
  email: 'one@example.invalid',
  firstName: 'One',
  lastName: 'Client',
  organisation: 'Test',
  phone: '',
  locale: 'fr',
  status: 'pending',
  createdAt: new Date().toISOString(),
  notify: {
    messages: true,
    files: true,
    appointments: true,
    weeklyPurge: true,
  },
};
const appointment: Appointment = {
  id: 'a',
  clientId: 'another-client',
  hostId: 'maeva',
  typeId: 'decouverte',
  start: iso('2026-10-27', 10),
  end: iso('2026-10-27', 10, 15),
  status: 'confirmed',
  change: {
    hostId: 'emilie',
    start: iso('2026-10-28', 14),
    end: iso('2026-10-28', 14, 15),
    at: iso('2026-10-26', 12),
  },
  createdAt: iso('2026-10-26', 12),
  updatedAt: iso('2026-10-26', 12),
  guest: null,
  topic: '',
  reply: '',
  meetingUrl: '',
  createdBy: 'team',
};
test('Paris DST conversion keeps opening hours stable at both transitions', () => {
  assert.equal(iso('2026-03-27', 10), '2026-03-27T09:00:00.000Z');
  assert.equal(iso('2026-03-30', 10), '2026-03-30T08:00:00.000Z');
  assert.equal(iso('2026-10-23', 10), '2026-10-23T08:00:00.000Z');
  assert.equal(iso('2026-10-26', 10), '2026-10-26T09:00:00.000Z');
});
test('all appointment lengths stay within 09:00–12:30 Paris time across clock changes', () => {
  const c = config();
  c.minNoticeHours = 0;
  for (const day of ['2026-03-23', '2026-03-30', '2026-10-19', '2026-10-26']) {
    const from = Date.parse(iso(day, 0));
    for (const type of c.types) {
      const slots = computeSlots(c, [], type.id, from, from + DAY, from);
      assert(slots.length > 0, `${day}: ${type.id} has morning slots`);
      assert.equal(slots[0].start, iso(day, 9));
      assert.equal(slots.at(-1)!.end, iso(day, 12, 30));
      for (const slot of slots) {
        const start = wallTime(slot.start), end = wallTime(slot.end);
        assert(start.hour * 60 + start.minute >= 9 * 60);
        assert(end.hour * 60 + end.minute <= 12 * 60 + 30);
        assert.equal(Date.parse(slot.end) - Date.parse(slot.start), type.minutes * 60_000);
        assert.deepEqual(slot.hostIds, ['maeva', 'emilie', 'damien']);
      }
    }
  }
});
test('both an appointment and its pending change reserve the host, with the buffer', () => {
  const c = config();
  c.minNoticeHours = 0;
  const slots = computeSlots(
    c,
    [appointment],
    'decouverte',
    Date.parse(iso('2026-10-27', 9)),
    Date.parse(iso('2026-10-29', 18)),
    Date.parse(iso('2026-10-26', 9)),
  );
  assert(
    !slots
      .find((s) => s.start === iso('2026-10-27', 10))
      ?.hostIds.includes('maeva'),
  );
  assert(
    !slots
      .find((s) => s.start === iso('2026-10-27', 10, 15))
      ?.hostIds.includes('maeva'),
  );
  assert(
    !slots
      .find((s) => s.start === iso('2026-10-28', 14))
      ?.hostIds.includes('emilie'),
  );
  assert(
    slots
      .find((s) => s.start === iso('2026-10-27', 10))
      ?.hostIds.includes('emilie'),
  );
});
test('closures, blocked time, minimum notice and horizon constrain public slots', () => {
  const c = config();
  c.minNoticeHours = 24;
  c.horizonDays = 2;
  c.closedDays = ['2026-10-28'];
  c.blocks = [
    {
      id: 'blocked',
      hostId: null,
      start: iso('2026-10-27', 9),
      end: iso('2026-10-27', 18),
      reason: 'Closed',
    },
  ];
  const now = Date.parse(iso('2026-10-26', 10));
  assert.deepEqual(
    computeSlots(c, [], 'decouverte', now, now + 10 * DAY, now),
    [],
  );
});
test('weekly retention respects the minimum age across the DST weekend; kept files stay', () => {
  const settings = {
    ...defaultRetention,
    weekday: 6,
    hour: 23,
    minimumDays: 3,
  };
  const createdAt = iso('2026-10-23', 12);
  const expiry = fileExpiry({ createdAt, kept: false }, settings)!;
  assert.equal(expiry, iso('2026-11-01', 23));
  assert(Date.parse(expiry) - Date.parse(createdAt) >= 3 * DAY);
  assert.equal(fileExpiry({ createdAt, kept: true }, settings), null);
  assert.equal(
    fileExpiry({ createdAt, kept: false }, { ...settings, enabled: false }),
    null,
  );
});
test('malformed scheduling settings cannot cause unbounded slot generation', () => {
  assert.throws(() => validateBooking({ ...config(), stepMinutes: 0 }), {
    code: 'invalid_input',
  });
  assert.throws(() => validateBooking({ ...config(), horizonDays: 10000 }), {
    code: 'invalid_input',
  });
  assert.throws(
    () =>
      validateBooking({
        ...config(),
        rules: [
          {
            id: 'x',
            hostId: 'unknown',
            weekday: 1,
            start: '10:00',
            end: '11:00',
          },
        ],
      }),
    { code: 'invalid_input' },
  );
});
test('online booking hosts must be a nonempty, unique subset of bookable hosts when configured', () => {
  validateBooking(config());
  validateBooking({ ...config(), bookingHostIds: ['emilie'] });
  for (const bookingHostIds of [[], ['unknown'], ['maxime'], ['emilie', 'emilie'], null, 'emilie'])
    assert.throws(
      () => validateBooking({ ...config(), bookingHostIds } as BookingConfig),
      { code: 'invalid_input' },
    );
});
function onlineBookingFixture() {
  const c = { ...config(), bookingHostIds: ['emilie'], minNoticeHours: 0 };
  const now = Date.now();
  const [slot] = computeSlots(c, [], 'decouverte', now + 2 * DAY, now + 10 * DAY, now);
  assert(slot);
  const appointments = new Map<string, Appointment>();
  const busy: TimeBlock[] = [];
  const repo = {
    setting: async () => structuredClone(c),
    setSetting: async (_key: string, value: BookingConfig) => Object.assign(c, structuredClone(value)),
    externalBusy: async () => structuredClone(busy),
    get: async (kind: string, id: string) => kind === 'profiles'
      ? structuredClone(user)
      : structuredClone(appointments.get(id) ?? null),
    list: async (kind: string) => kind === 'appointments' ? structuredClone([...appointments.values()]) : [],
    put: async (kind: string, value: Appointment) => {
      if (kind === 'appointments') appointments.set(value.id, structuredClone(value));
    },
    email: async () => {},
  } as unknown as Repository;
  return { c, repo, slot, appointments, busy };
}
test('website and client slots require Emilie even when another host is free', async () => {
  const { repo, slot, busy } = onlineBookingFixture();
  busy.push({ id: 'emilie-busy', hostId: 'emilie', start: slot.start, end: slot.end, reason: 'Google Calendar' });
  const to = new Date(Date.parse(slot.start) + HOUR).toISOString();
  for (const person of [null, structuredClone(user)]) {
    const svc = new PortalService(repo, person);
    assert(!(await svc.availableSlots('decouverte', slot.start, to)).some((s) => s.start === slot.start));
    assert.deepEqual(await svc.availableSlots('decouverte', slot.start, to, 'maeva'), []);
    await assert.rejects(svc.requestAppointment({
      typeId: 'decouverte', start: slot.start, topic: '',
      guest: { name: 'Test Guest', email: 'guest@example.invalid', organisation: '', phone: '' },
    }), { code: 'slot_taken' });
    await assert.rejects(svc.requestAppointment({
      typeId: 'decouverte', start: slot.start, hostId: 'maeva', topic: '',
      guest: { name: 'Test Guest', email: 'guest@example.invalid', organisation: '', phone: '' },
    }), { code: 'slot_taken' });
  }
});
test('online bookings assign Emilie and clients cannot choose another host for a change', async () => {
  for (const person of [null, structuredClone(user)]) {
    const { repo, slot, appointments } = onlineBookingFixture();
    const svc = new PortalService(repo, person);
    const to = new Date(Date.parse(slot.start) + HOUR).toISOString();
    const slots = await svc.availableSlots('decouverte', slot.start, to);
    assert.deepEqual(slots[0].hostIds, ['emilie']);
    await assert.rejects(svc.requestAppointment({
      typeId: 'decouverte', start: slot.start, hostId: 'maeva', topic: '',
      guest: { name: 'Test Guest', email: 'guest@example.invalid', organisation: '', phone: '' },
    }), { code: 'slot_taken' });
    const requested = await svc.requestAppointment({
      typeId: 'decouverte', start: slot.start, topic: '',
      guest: { name: 'Test Guest', email: 'guest@example.invalid', organisation: '', phone: '' },
    });
    assert.equal(requested.hostId, 'emilie');
    assert.equal(appointments.get(requested.id)?.hostId, 'emilie');
    if (person) {
      await assert.rejects(svc.requestChange(requested.id, slot.start, 'maeva'), { code: 'slot_taken' });
      // Older appointments assigned by the team also move through the current online policy.
      appointments.set(requested.id, { ...requested, hostId: 'maeva' });
      assert.equal((await svc.requestChange(requested.id, slot.start)).hostId, 'emilie');
    }
  }
});
test('Emilie-only online policy leaves administrator scheduling and legacy configurations intact', async () => {
  const { c, repo, slot, busy } = onlineBookingFixture();
  const admin = { ...structuredClone(user), role: 'admin' as const, status: 'active' as const };
  busy.push({ id: 'emilie-busy', hostId: 'emilie', start: slot.start, end: slot.end, reason: 'Google Calendar' });
  const svc = new PortalService(repo, admin);
  const to = new Date(Date.parse(slot.start) + HOUR).toISOString();
  assert((await svc.availableSlots('decouverte', slot.start, to, 'maeva')).some((s) => s.start === slot.start));
  const scheduled = await svc.scheduleAppointment({
    typeId: 'decouverte', start: slot.start, hostId: 'maeva', clientId: user.id, guest: null,
    topic: '', meetingUrl: '',
  });
  assert.equal(scheduled.hostId, 'maeva');
  // Persisting unrelated admin settings retains the online policy.
  assert.deepEqual((await svc.updateBookingConfig({ bufferMinutes: 15 })).bookingHostIds, ['emilie']);
  await svc.updateBookingConfig({ bookingHostIds: ['maeva', 'emilie'] });
  assert.deepEqual(c.bookingHostIds, ['maeva', 'emilie']);
  delete (c as BookingConfig).bookingHostIds;
  busy.length = 0;
  const legacy = await new PortalService(repo, null).availableSlots('decouverte', slot.start, to);
  assert(legacy[0].hostIds.includes('damien'));
});
test('clients cannot promote themselves, read another conversation or change its appointment', async () => {
  let written: User | undefined;
  const repo = {
    put: async (_kind: string, value: User) => {
      written = value;
    },
    get: async () => structuredClone(appointment),
  } as unknown as Repository;
  const svc = new PortalService(repo, structuredClone(user));
  await svc.updateProfile({
    firstName: 'Updated',
    role: 'admin',
    status: 'active',
    email: 'evil@example.invalid',
  } as never);
  assert.equal(written?.role, 'client');
  assert.equal(written?.status, 'pending');
  assert.equal(written?.email, user.email);
  await assert.rejects(svc.listMessages('another-client'), {
    code: 'forbidden',
  });
  await assert.rejects(svc.cancelAppointment(appointment.id), {
    code: 'forbidden',
  });
  await assert.rejects(svc.listClients(), { code: 'forbidden' });
  await assert.rejects(
    new PortalService(repo, { ...user, status: 'disabled' }).listTeam(),
    { code: 'account_disabled' },
  );
});
test('public booking configuration withholds private formats and blocked-time reasons', async () => {
  const c: BookingConfig = config();
  c.blocks = [
    {
      id: 'private',
      hostId: null,
      start: iso('2026-10-27', 9),
      end: iso('2026-10-27', 12),
      reason: 'Private appointment',
    },
  ];
  const svc = new PortalService(
    { setting: async () => structuredClone(c) } as unknown as Repository,
    null,
  );
  const publicConfig = await svc.getBookingConfig();
  assert.equal(publicConfig.blocks.length, 0);
  assert(publicConfig.types.every((t) => t.public));
});
test('slot requests are bounded and require authorization to ignore held appointments', async () => {
  const svc = new PortalService(
    { setting: async () => config() } as unknown as Repository,
    null,
  );
  await assert.rejects(
    svc.availableSlots('decouverte', '2026-10-26', '2027-10-26'),
    { code: 'invalid_input' },
  );
  await assert.rejects(
    svc.availableSlots(
      'decouverte',
      '2026-10-26',
      '2026-10-28',
      undefined,
      'secret',
    ),
    { code: 'unauthenticated' },
  );
  assert.equal(HOUR, 3600000);
});
test('the team is told what happened, when, and where to deal with it', () => {
  const message = teamNotice('message', { name: 'Jeanne  Dupont\n' }, 'client-1', 'fr');
  assert.equal(message.subject, 'LDgenX — Nouveau message de Jeanne Dupont');
  assert.match(message.body, /https:\/\/www\.ldgenx\.fr\/admin\/messages\?client=client-1/);
  const request = teamNotice(
    'appointment_requested',
    { name: 'Jeanne Dupont', start: '2026-11-03T13:00:00.000Z' },
    null,
    'fr',
  );
  assert.equal(request.subject, 'LDgenX — Demande de rendez-vous : Jeanne Dupont');
  assert.match(request.body, /mardi 3 novembre 2026/);
  assert.match(request.body, /14:00/);
  assert.match(request.body, /\/admin\/demandes/);
  const english = teamNotice('inquiry', { name: 'Jane' }, null, 'en');
  assert.equal(english.subject, 'LDgenX — New message from the website: Jane');
  assert.match(english.body, /\/admin\/messages\?vue=site/);
  assert.match(teamNotice('appointment_moved', { name: 'J' }, null, 'fr').body, /\/admin\/agenda/);
});
test('two consecutive client messages produce two separate admin emails without their contents', async () => {
  const administrator: User = {
    ...structuredClone(user),
    id: 'notification-admin',
    email: 'admin.ldgenx@gmail.com',
    role: 'admin',
    status: 'active',
  };
  const queued = new Map<string, { recipient: string; body: string }>();
  const repo = {
    get: async () => structuredClone(user),
    list: async (kind: string) => kind === 'profiles' ? [administrator] : [],
    put: async () => {},
    email: async (recipient: string, _subject: string, body: string, sourceId: string, dedupeKey?: string) => {
      queued.set(dedupeKey ?? sourceId, { recipient, body });
    },
  } as unknown as Repository;
  const svc = new PortalService(repo, structuredClone(user));
  await svc.sendMessage(user.id, 'Private first message', []);
  await svc.sendMessage(user.id, 'Private second message', []);
  assert.equal(queued.size, 2);
  for (const item of queued.values()) {
    assert.equal(item.recipient, 'admin.ldgenx@gmail.com');
    assert(!item.body.includes('Private first message'));
    assert(!item.body.includes('Private second message'));
    assert(item.body.includes('/admin/messages?client=' + user.id));
  }
});
test('appointment requests email the administrator only when appointment alerts are enabled', async () => {
  const c = config(), now = Date.now();
  const [slot] = computeSlots(c, [], 'decouverte', now + 2 * DAY, now + 10 * DAY, now);
  assert(slot);
  for (const enabled of [true, false]) {
    const administrator: User = {
      ...structuredClone(user),
      id: 'notification-admin',
      email: 'admin.ldgenx@gmail.com',
      role: 'admin',
      status: 'active',
      notify: { ...user.notify, messages: false, appointments: enabled },
    };
    const activity: Activity[] = [];
    const queued: { recipient: string; subject: string; sourceId?: string; dedupeKey?: string }[] = [];
    const repo = {
      setting: async () => c,
      get: async () => structuredClone(user),
      list: async (kind: string) => kind === 'profiles' ? [administrator] : [],
      put: async (kind: string, value: Activity) => {
        if (kind === 'activity') activity.push(value);
      },
      email: async (recipient: string, subject: string, _body: string, sourceId?: string, dedupeKey?: string) => {
        queued.push({ recipient, subject, sourceId, dedupeKey });
      },
    } as unknown as Repository;
    const requested = await new PortalService(repo, structuredClone(user)).requestAppointment({
      typeId: 'decouverte', start: slot.start, hostId: slot.hostIds[0], topic: '',
    });
    assert.equal(requested.status, 'requested');
    assert.equal(activity.length, 1);
    assert.equal(activity[0].kind, 'appointment_requested');
    assert.equal(queued.length, enabled ? 1 : 0);
    if (enabled) {
      assert.equal(queued[0].recipient, administrator.email);
      assert.equal(queued[0].subject, 'LDgenX — Demande de rendez-vous : One Client');
      assert.equal(queued[0].sourceId, activity[0].id);
      assert.equal(queued[0].dedupeKey, `activity:${activity[0].id}:${administrator.id}`);
    }
  }
});
test('someone who books without an account gets a sentence, not raw data', () => {
  const mail = guestNotice({
    status: 'confirmed',
    start: '2026-11-03T13:00:00.000Z',
    reply: '',
    meetingUrl: 'https://meet.google.com/abc',
  });
  assert.match(mail, /Votre rendez-vous avec LDgenX est confirmé/);
  assert.match(mail, /mardi 3 novembre 2026/);
  assert.match(mail, /Your appointment with LDgenX is confirmed/);
  assert.match(mail, /https:\/\/meet\.google\.com\/abc/);
  assert(!mail.includes('confirmed\n'));
  assert(!mail.includes('2026-11-03T'));
});
