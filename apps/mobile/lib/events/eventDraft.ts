import {
  MAX_EVENT_BIRTH_YEAR,
  MIN_EVENT_BIRTH_YEAR,
  type EventData,
  type EventDataInput,
} from '@cultuvilla/shared/models/event/EventDataModel';
import {
  maxSeriesDays,
  seriesOccurrences,
  seriesSpanDays,
  type SeriesRule,
} from '@cultuvilla/shared/models/event/EventSeriesModel';
import { isUsableSignupField, type SignupFieldSpec } from '@cultuvilla/shared/models/event/SignupFieldModel';
import { EVENT_CHILD_AGE_MAX, EVENT_PRICE_MAX_CENTS, type EventPrices } from '@cultuvilla/shared/models/event/EventPricesModel';
import { parseEuroCents } from '@cultuvilla/shared/models/organization';
import { buildLocationData, type LatLng } from '@cultuvilla/shared/models/core/LocationDataModel';
import { editionContaining, type FiestaEdition } from '@cultuvilla/shared/models/fiesta/FiestaEditionModel';

export type Recurrence = 'weekly' | 'monthly' | 'yearly';

/**
 * Every editable field of the event form, as its inputs hold it. Numbers the
 * user types stay strings so a half-typed value doesn't fight the state; the
 * payload builders parse them.
 */
export interface EventDraft {
  title: string;
  description: string;
  startDate: Date | null;
  /** Optional multi-day end; null = single-day event. For a series only its
   *  time is used — the end of each occurrence's slot, on that same day. */
  endDate: Date | null;
  // Recurrence (create only). A weekly or monthly one is a series: every
  // occurrence through the last calendar day becomes its own event doc on
  // submit, weekly ones on the chosen weekdays (ISO 1–7). A yearly one is a
  // single edition flagged `repeatsYearly`. With `dateVaries` a monthly one is
  // a single edition too: its next day can't be derived, so there is no series.
  recurring: boolean;
  recurrence: Recurrence;
  dateVaries: boolean;
  repeatWeekdays: number[];
  repeatUntil: Date | null;
  coords: LatLng | null;
  locationName: string;
  maxAttendees: string;
  telephoneRequired: boolean;
  requiresPayment: boolean;
  // Prices, as typed (euros, "12" or "12,50"), read only while
  // requiresPayment is on. All blank = money is collected but no price is
  // named, as before prices existed. The child price and its age go together;
  // the socio price is for the price group's socios (`priceOrgId`).
  adultPrice: string;
  childPrice: string;
  childUpToAge: string;
  socioPrice: string;
  /** The price group the event was loaded with (edit/copy); null on create,
   *  where it is derived from the organizers the creator administers. */
  priceOrgId: string | null;
  /** 1 = ordinary individual sign-up. */
  signupGroupSize: number;
  // Advisory birth-year window ("nacidos entre X y Y"). The window is one
  // decision — "¿limito la edad?" — and an optional refinement. Switching it
  // off keeps whatever was typed so a mis-tap doesn't destroy it; the payload
  // reads the toggle, not the text.
  birthYearLimited: boolean;
  minBirthYear: string;
  maxBirthYear: string;
  /** Off = the event takes no sign-ups through the app (entrada libre, or a
   *  list kept elsewhere). `signupInfo` then replaces the sign-up button. */
  signupEnabled: boolean;
  signupInfo: string;
  /** Default on: in a pueblo, seeing who is going is what drives sign-ups. */
  attendeesPublic: boolean;
  /** Restrict the event to the members of its single organizing org. Kept as a
   *  boolean rather than the org id itself so the switch survives the user
   *  swapping which org organizes; the id is derived (`visibilityOrgId`). */
  privateToOrg: boolean;
  /** Off by default: the Preguntas step only exists once the creator asks for a form. */
  formEnabled: boolean;
  signupFields: SignupFieldSpec[];
  organizerUserIds: string[];
  organizerOrgIds: string[];
  /** The cover already stored (edit), or last year's flyer (copy). */
  existingImageURL: string | null;
  /** Put the event on the programme of the fiesta edition its date falls in,
   *  when there is one. On by default: an event dated in the fiestas usually
   *  is part of them, and turning it off is one tap. */
  inFiesta: boolean;
}

/** What edit mode knows about the event as loaded, before any edit. */
export interface LoadedEvent extends Pick<EventData, 'series' | 'startDate' | 'visibilityOrgId' | 'createdBy' | 'fiestaEditionId'> {
  id: string;
  /** Answers already collected are keyed by these rows' ids, so once the event
   *  has sign-ups the existing rows are frozen and only new ones can be added. */
  lockedFieldCount: number;
  /** Seats already booked were seated against the old size (firestore.rules
   *  enforces the same, see isFrozenGroupSizeChange). */
  groupSizeLocked: boolean;
  existingSignupCount: number;
  /** Whether it took sign-ups when the form opened: flipping the flag off is
   *  only destructive from that state. */
  signupWasEnabled: boolean;
}

/** The create-mode defaults. The creator's uid is seeded separately, once auth resolves. */
export function blankEventDraft(startDate: Date | null, organizerOrgId?: string): EventDraft {
  return {
    title: '',
    description: '',
    startDate,
    endDate: null,
    recurring: false,
    recurrence: 'yearly',
    dateVaries: false,
    repeatWeekdays: [],
    repeatUntil: null,
    coords: null,
    locationName: '',
    maxAttendees: '',
    telephoneRequired: false,
    requiresPayment: false,
    adultPrice: '',
    childPrice: '',
    childUpToAge: '',
    socioPrice: '',
    priceOrgId: null,
    signupGroupSize: 1,
    birthYearLimited: false,
    minBirthYear: '',
    maxBirthYear: '',
    signupEnabled: true,
    signupInfo: '',
    attendeesPublic: true,
    privateToOrg: false,
    formEnabled: false,
    signupFields: [],
    organizerUserIds: [],
    organizerOrgIds: organizerOrgId ? [organizerOrgId] : [],
    existingImageURL: null,
    inFiesta: true,
  };
}

/** Shows an amount back in a price input: "12" or "12,50". */
function centsText(cents: number | null): string {
  if (cents === null) return '';
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace('.', ',');
}

function pricesDraft(
  prices: EventPrices | null,
): Pick<EventDraft, 'adultPrice' | 'childPrice' | 'childUpToAge' | 'socioPrice' | 'priceOrgId'> {
  return {
    adultPrice: centsText(prices?.adultCents ?? null),
    childPrice: centsText(prices?.childCents ?? null),
    childUpToAge: prices?.childUpToAge == null ? '' : String(prices.childUpToAge),
    socioPrice: centsText(prices?.socioCents ?? null),
    priceOrgId: prices?.orgId ?? null,
  };
}

/** What is wrong with the typed prices, if anything. */
export type PriceError = 'adult' | 'child' | 'childAge' | 'socio';

/**
 * The prices a draft saves, or why it can't. `priceOrgId` is the group the
 * money belongs to (see derivePriceOrgId). Null with no error = no price.
 */
export function draftPrices(
  d: Pick<EventDraft, 'requiresPayment' | 'adultPrice' | 'childPrice' | 'childUpToAge' | 'socioPrice'>,
  priceOrgId: string | null,
): { prices: EventPrices | null; priceError: PriceError | null } {
  const adult = d.adultPrice.trim();
  const child = d.childPrice.trim();
  const age = d.childUpToAge.trim();
  const socio = priceOrgId === null ? '' : d.socioPrice.trim();
  if (!d.requiresPayment || (!adult && !child && !age && !socio)) return { prices: null, priceError: null };
  const cents = (text: string) => {
    const value = parseEuroCents(text);
    return value !== null && value <= EVENT_PRICE_MAX_CENTS ? value : null;
  };
  const adultCents = cents(adult);
  if (adultCents === null) return { prices: null, priceError: 'adult' };
  const childCents = child ? cents(child) : null;
  if (child && childCents === null) return { prices: null, priceError: 'child' };
  const childUpToAge = age ? Number(age) : null;
  if (
    (child && !age) ||
    (!child && age) ||
    (childUpToAge !== null && (!Number.isInteger(childUpToAge) || childUpToAge < 0 || childUpToAge > EVENT_CHILD_AGE_MAX))
  ) {
    return { prices: null, priceError: 'childAge' };
  }
  const socioCents = socio ? cents(socio) : null;
  if (socio && socioCents === null) return { prices: null, priceError: 'socio' };
  return {
    prices: { orgId: priceOrgId, socioCents, adultCents, childCents, childUpToAge },
    priceError: null,
  };
}

/**
 * The group the event's money belongs to: the one it was loaded with while it
 * still organizes the event (keeping it needs no authority), else the first
 * organizing group the editor administers — firestore.rules let only its
 * admins name it. Null when neither applies.
 */
export function derivePriceOrgId(
  d: Pick<EventDraft, 'priceOrgId' | 'organizerOrgIds'>,
  adminOrgIds: readonly string[],
): string | null {
  if (d.priceOrgId !== null && d.organizerOrgIds.includes(d.priceOrgId)) return d.priceOrgId;
  return d.organizerOrgIds.find((id) => adminOrgIds.includes(id)) ?? null;
}

/** The same wall-clock moment a year later — the next edition of a yearly event. */
function nextYear(d: Date): Date {
  const out = new Date(d);
  out.setFullYear(out.getFullYear() + 1);
  return out;
}

/** `time`'s hour and minute on `day`'s calendar date. */
function timeOnDay(day: Date, time: Date): Date {
  const out = new Date(day);
  out.setHours(time.getHours(), time.getMinutes(), 0, 0);
  return out;
}

type PrefillSource = Pick<
  EventData,
  | 'title'
  | 'description'
  | 'startDate'
  | 'endDate'
  | 'location'
  | 'maxAttendees'
  | 'telephoneRequired'
  | 'requiresPayment'
  | 'prices'
  | 'signupGroupSize'
  | 'minBirthYear'
  | 'maxBirthYear'
  | 'signupEnabled'
  | 'signupInfo'
  | 'attendeesVisibility'
  | 'signupFields'
  | 'organizerUserIds'
  | 'organizerOrgIds'
  | 'visibilityOrgId'
  | 'imageURL'
  | 'repeatsMonthly'
  | 'repeatDateVaries'
  | 'fiestaEditionId'
>;

/**
 * The form prefilled from a stored event, on top of `base` (the fields an
 * event doesn't carry — the recurrence's weekdays and last day — keep base's).
 * Edit mode loads the event as it is. Copy mode is next year's edition: its
 * dates move a year (or clear when the date varies, the one thing left for the
 * organizer to fill in), the copier leads the organizers, and it recurs.
 */
export function draftFromEvent(
  base: EventDraft,
  ev: PrefillSource,
  opts: { mode: 'edit' } | { mode: 'copy'; uid: string },
): EventDraft {
  const signupFields = ev.signupFields ?? [];
  const shared: EventDraft = {
    ...base,
    title: ev.title,
    description: ev.description,
    coords: ev.location?.coordinates ?? null,
    locationName: ev.location?.displayName ?? '',
    maxAttendees: ev.maxAttendees != null ? String(ev.maxAttendees) : '',
    telephoneRequired: !!ev.telephoneRequired,
    requiresPayment: !!ev.requiresPayment,
    ...pricesDraft(ev.prices ?? null),
    signupGroupSize: ev.signupGroupSize,
    minBirthYear: ev.minBirthYear == null ? '' : String(ev.minBirthYear),
    maxBirthYear: ev.maxBirthYear == null ? '' : String(ev.maxBirthYear),
    birthYearLimited: ev.minBirthYear != null || ev.maxBirthYear != null,
    signupEnabled: ev.signupEnabled !== false,
    signupInfo: ev.signupInfo ?? '',
    attendeesPublic: ev.attendeesVisibility !== 'organizers',
    signupFields,
    formEnabled: signupFields.length > 0,
    organizerOrgIds: ev.organizerOrgIds ?? [],
    privateToOrg: ev.visibilityOrgId !== null,
    existingImageURL: ev.imageURL ?? null,
  };
  if (opts.mode === 'edit') {
    return {
      ...shared,
      startDate: ev.startDate,
      endDate: ev.endDate ?? null,
      organizerUserIds: ev.organizerUserIds ?? [],
      inFiesta: ev.fiestaEditionId != null,
    };
  }
  return {
    ...shared,
    startDate: ev.repeatDateVaries ? null : nextYear(ev.startDate),
    endDate: ev.endDate && !ev.repeatDateVaries ? nextYear(ev.endDate) : null,
    organizerUserIds: [opts.uid, ...(ev.organizerUserIds ?? []).filter((id) => id !== opts.uid)],
    recurring: true,
    recurrence: ev.repeatsMonthly ? 'monthly' : 'yearly',
    dateVaries: ev.repeatDateVaries,
    // Next year's edition joins next year's fiestas, once they are dated.
    inFiesta: true,
  };
}

export function loadedFromEvent(
  ev: Pick<EventData, 'series' | 'startDate' | 'visibilityOrgId' | 'createdBy' | 'signupFields' | 'totalCount' | 'signupEnabled'> & {
    fiestaEditionId?: string | null;
    id: string;
  },
): LoadedEvent {
  return {
    id: ev.id,
    series: ev.series,
    startDate: ev.startDate,
    visibilityOrgId: ev.visibilityOrgId,
    createdBy: ev.createdBy,
    fiestaEditionId: ev.fiestaEditionId ?? null,
    lockedFieldCount: ev.totalCount > 0 ? (ev.signupFields ?? []).length : 0,
    groupSizeLocked: ev.totalCount > 0,
    existingSignupCount: ev.totalCount,
    signupWasEnabled: ev.signupEnabled !== false,
  };
}

export interface DerivedEventDraft {
  /**
   * A private event names exactly one org, and that org must be one of the
   * organizers — the switch is only offered in that case, but a stale toggle
   * left behind by adding a second org must not slip through. The same value
   * is saved AND used to build the event's URL, so a private event is never
   * opened at a URL that spells out its title. A day of a series keeps the
   * series' stored visibility whatever the organizer set becomes: the rules
   * refuse a change on one occurrence.
   */
  visibilityOrgId: string | null;
  varyingDate: boolean;
  seriesFrequency: 'weekly' | 'monthly' | null;
  isSeries: boolean;
  weekly: boolean;
  repeatsYearly: boolean;
  repeatsMonthly: boolean;
  seriesRule: SeriesRule | null;
  /** A series' slot end: the picked end time on the first day. */
  slotEnd: Date | null;
  seriesEndInvalid: boolean;
  seriesUntilInvalid: boolean;
  birthYearOutOfBounds: boolean;
  birthYearRangeInvalid: boolean;
  /** Saving would wipe the roster: sign-ups are being switched off on an event that has some. */
  signupsWouldBeWiped: boolean;
  lockedFieldCount: number;
  /** The fiesta edition the start date falls in — what the form offers to join. Never for a series. */
  fiestaEditionOffer: string | null;
  /** What is saved: the offer when `inFiesta`, else null. */
  fiestaEditionId: string | null;
  /** The group the event's money belongs to (derivePriceOrgId). */
  priceOrgId: string | null;
  prices: EventPrices | null;
  priceError: PriceError | null;
}

const yearOutOfBounds = (y: number | null) =>
  y !== null && (!Number.isInteger(y) || y < MIN_EVENT_BIRTH_YEAR || y > MAX_EVENT_BIRTH_YEAR);

type EditionDays = Pick<FiestaEdition, 'id' | 'startDay' | 'endDay'>;

/**
 * `loaded` is the event being edited, or null when composing a new one.
 * `editions` are the village's fiesta editions, or null while they load —
 * then an edit keeps the edition it has, so a quick save never drops it.
 */
export function deriveEventDraft(
  d: EventDraft,
  loaded: LoadedEvent | null,
  editions: readonly EditionDays[] | null = [],
  /** Organizing groups the editor administers: who may name the price group. */
  adminOrgIds: readonly string[] = [],
): DerivedEventDraft {
  const visibilityOrgId = loaded?.series
    ? loaded.visibilityOrgId
    : d.privateToOrg && d.organizerOrgIds.length === 1
      ? (d.organizerOrgIds[0] ?? null)
      : null;

  // A blank end is an open-ended window, not an error.
  const minYear = d.minBirthYear.trim() ? Number(d.minBirthYear) : null;
  const maxYear = d.maxBirthYear.trim() ? Number(d.maxBirthYear) : null;
  const birthYearOutOfBounds = d.birthYearLimited && (yearOutOfBounds(minYear) || yearOutOfBounds(maxYear));
  const birthYearRangeInvalid =
    d.birthYearLimited && minYear !== null && maxYear !== null && maxYear < minYear;

  const varyingDate = d.recurring && d.recurrence !== 'weekly' && d.dateVaries;
  const seriesFrequency = !d.recurring || varyingDate || d.recurrence === 'yearly' ? null : d.recurrence;
  const isSeries = seriesFrequency !== null;
  const weekly = seriesFrequency === 'weekly';
  const seriesRule: SeriesRule | null =
    seriesFrequency === 'weekly' && d.repeatUntil
      ? { frequency: 'weekly', weekdays: d.repeatWeekdays, until: d.repeatUntil }
      : seriesFrequency === 'monthly' && d.repeatUntil
        ? { frequency: 'monthly', until: d.repeatUntil }
        : null;

  // Every occurrence shifts the slot's start and end by the same number of days.
  const { startDate, endDate, repeatUntil } = d;
  const slotEnd = isSeries && startDate && endDate ? timeOnDay(startDate, endDate) : null;
  const seriesEndInvalid = slotEnd !== null && startDate !== null && slotEnd <= startDate;
  const seriesUntilInvalid =
    isSeries &&
    (!repeatUntil ||
      !startDate ||
      seriesSpanDays(startDate, repeatUntil) < 0 ||
      seriesSpanDays(startDate, repeatUntil) > maxSeriesDays(seriesFrequency) ||
      (seriesRule !== null &&
        (!weekly || d.repeatWeekdays.length > 0) &&
        seriesOccurrences({ startDate, endDate: null }, seriesRule).length === 0));

  const priceOrgId = derivePriceOrgId(d, adminOrgIds);

  const onSeries = isSeries || (loaded?.series ?? null) !== null;
  const fiestaEditionOffer =
    onSeries || !startDate || editions === null ? null : (editionContaining(editions, startDate)?.id ?? null);
  const fiestaEditionId =
    editions === null ? (loaded?.fiestaEditionId ?? null) : d.inFiesta ? fiestaEditionOffer : null;

  return {
    visibilityOrgId,
    varyingDate,
    seriesFrequency,
    isSeries,
    weekly,
    repeatsYearly: d.recurring && d.recurrence === 'yearly',
    repeatsMonthly: varyingDate && d.recurrence === 'monthly',
    seriesRule,
    slotEnd,
    seriesEndInvalid,
    seriesUntilInvalid,
    birthYearOutOfBounds,
    birthYearRangeInvalid,
    signupsWouldBeWiped:
      loaded !== null && loaded.signupWasEnabled && !d.signupEnabled && loaded.existingSignupCount > 0,
    lockedFieldCount: loaded?.lockedFieldCount ?? 0,
    fiestaEditionOffer,
    fiestaEditionId,
    priceOrgId,
    ...draftPrices(d, priceOrgId),
  };
}

/** A draft the steps have validated: it has a start and a location. */
export type ReadyEventDraft = EventDraft & { startDate: Date; coords: LatLng };

/** The fields create and update write alike, each converted in this one place. */
function commonFields(d: ReadyEventDraft, x: DerivedEventDraft, villageName: string) {
  // A window is only read by the in-app sign-up sheet, so it is dropped
  // outright when in-app sign-ups are off — same rule as signupInfo, and the
  // one firestore.rules encodes.
  const yearsApply = d.signupEnabled && d.birthYearLimited;
  // Half-finished rows (no label yet, or a select with no options to pick)
  // would be unanswerable, so they never reach the event doc. Locked rows are
  // kept verbatim — dropping one would break the additive-only rule. With the
  // form switched off the questions are dropped, which is only reachable while
  // none are locked (the toggle is disabled otherwise).
  const signupFields = (d.formEnabled ? d.signupFields : [])
    .map((f) => ({
      ...f,
      label: f.label.trim(),
      // The options editor appends an empty row as you type; a blank option is
      // unanswerable and fails the model's `min(1)` on read.
      options: f.options.map((o) => o.trim()).filter((o) => o.length > 0),
    }))
    .filter((f, i) => i < x.lockedFieldCount || (f.label.length > 0 && isUsableSignupField(f)));
  // A note about signing up elsewhere is only meaningful with in-app sign-ups off.
  const signupInfo = d.signupInfo.trim() ? d.signupInfo.trim() : null;

  return {
    title: d.title.trim(),
    description: d.description.trim(),
    startDate: d.startDate,
    endDate: d.endDate,
    location: buildLocationData({
      coordinates: d.coords,
      displayName: d.locationName.trim() || villageName,
    }),
    maxAttendees: d.maxAttendees.trim() ? Number(d.maxAttendees) : null,
    telephoneRequired: d.telephoneRequired,
    requiresPayment: d.requiresPayment,
    prices: x.prices,
    signupEnabled: d.signupEnabled,
    signupInfo: d.signupEnabled ? null : signupInfo,
    attendeesVisibility: d.attendeesPublic ? ('members' as const) : ('organizers' as const),
    signupFields,
    signupGroupSize: d.signupGroupSize,
    minBirthYear: yearsApply && d.minBirthYear.trim() ? Number(d.minBirthYear) : null,
    maxBirthYear: yearsApply && d.maxBirthYear.trim() ? Number(d.maxBirthYear) : null,
    organizerUserIds: d.organizerUserIds,
    organizerOrgIds: d.organizerOrgIds,
    visibility: x.visibilityOrgId === null ? ('public' as const) : ('organization' as const),
    visibilityOrgId: x.visibilityOrgId,
    fiestaEditionId: x.fiestaEditionId,
  };
}

/** The patch an edit saves. The cover is patched separately, and only when replaced. */
export function buildEventUpdate(
  d: ReadyEventDraft,
  x: DerivedEventDraft,
  ctx: { villageName: string },
): ReturnType<typeof commonFields> {
  return commonFields(d, x, ctx.villageName);
}

/** A new event (or a series' template: the caller swaps in the slot end). */
export function buildEventCreateInput(
  d: ReadyEventDraft,
  x: DerivedEventDraft,
  ctx: {
    uid: string;
    municipalityId: string;
    villageName: string;
    villageCoordinates: LatLng | null;
    /** A newly picked cover is uploaded after create, under the new id. */
    hasNewCover: boolean;
  },
): Omit<EventDataInput, 'villageSlug' | 'series'> {
  return {
    ...commonFields(d, x, ctx.villageName),
    // Copy mode reuses last year's flyer unless a new one is picked.
    imageURL: ctx.hasNewCover ? null : d.existingImageURL,
    repeatsYearly: x.repeatsYearly,
    repeatsMonthly: x.repeatsMonthly,
    repeatDateVaries: x.varyingDate,
    status: 'published',
    createdBy: ctx.uid,
    municipalityId: ctx.municipalityId,
    villageName: ctx.villageName,
    villageCoordinates: ctx.villageCoordinates,
  };
}
