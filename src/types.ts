// Tipos del cliente independiente. Antes venían de las acciones del
// artefacto de Muse; ahora son el contrato con el servidor propio
// (POST /actions {action, args}). Si el servidor cambia un campo,
// hay que cambiarlo aquí y en el servidor a la vez.

export type Cycle = "weekly" | "monthly" | "bimonthly" | "fourweekly" | "quarterly" | "semiannual" | "yearly";
export type Status = "active" | "paused" | "cancelled";
export type Channel = "apple" | "google" | "paypal" | "web" | "other";
export type Currency = "EUR" | "USD" | "GBP";
export type Tab = "home" | "analysis" | "manage" | "account";

export type Sub = {
  id: number;
  name: string;
  amountCents: number;
  billingDay: number;
  billingMonth: number | null;
  billingWeekday: number | null;
  cycle: Cycle;
  color: string;
  notes: string;
  active: boolean;
  category: string;
  paymentMethod: string;
  reminderDays: number;
  trialEndsOn: string | null;
  startDate: string | null;
  endDate: string | null;
  website: string;
  splitCount: number;
  payerName: string;
  myShareCents: number | null;
  status: Status;
  variableAmount: boolean;
  amountMinCents: number | null;
  amountMaxCents: number | null;
  pauseUntil: string | null;
  commitmentEnd: string | null;
  cancelUrl: string;
  billingChannel: Channel;
  currency: Currency;
  annualPriceCents: number | null;
  sharedWith: string;
  anchorDate: string | null;
  inactiveFrom: string | null;
  inactiveUntil: string | null;
  logoKey: string | null;
  logoUrl: string | null;
  lastUsedOn: string | null;
};

export type Settings = {
  budgetCents: number | null;
  currency: Currency;
  paydayDay: number | null;
  email: string;
  /** El correo extra solo recibe el resumen de los lunes si está
   * verificado; los avisos de cobro van solo a los miembros (D7). */
  emailVerified?: boolean;
  /** Resumen automático los lunes (D7), apagado por defecto. */
  weeklySummary: boolean;
  usdRateMilli: number;
  gbpRateMilli: number;
  /** D1: si eres quien creó el hogar (botones que solo ve el dueño). */
  isOwner?: boolean;
  /** D8: espacio de archivos del hogar. */
  storageUsedBytes?: number;
  storageMaxBytes?: number;
  attachmentCount?: number;
  attachmentMaxCount?: number;
};

/** Adjunto dentro de una copia de seguridad (D6). */
export type BackupAttachment = {
  subscriptionId: number;
  kind: "recibo" | "cancelacion" | "otro";
  fileName: string;
  mimeType: string;
  dataBase64: string;
};

export type PriceChange = {
  id: number; subscriptionId: number; oldCents: number;
  newCents: number; effectiveDate: string;
};
export type ChargeRecord = {
  id: number; subscriptionId: number; chargeDate: string;
  status: "paid" | "failed" | "skipped"; amountCents: number;
  /** Compartida: Bizum ya enviado a quien paga (o devuelto). */
  settled?: boolean;
};
export type Attachment = {
  id: number; subscriptionId: number;
  kind: "recibo" | "cancelacion" | "otro";
  fileName: string; mimeType: string; url: string;
};
export type TrashItem = { subscription: Sub; deletedAt: string; daysLeft: number };

export type Preset = { name: string; color: string; category: string; priceCents?: number; channel?: Channel; variable?: boolean; cycleHint?: Cycle; logo?: string };
export type Occurrence = { sub: Sub; date: Date; amountCents: number; recordStatus: "paid" | "failed" | "skipped" | null; settled: boolean; cancelledEnd?: boolean };

export type Payload = {
  name: string; amountCents: number; billingDay: number; billingMonth: number | null;
  billingWeekday: number | null; cycle: Cycle; color: string; notes: string; active: boolean;
  category: string; paymentMethod: string; reminderDays: number; trialEndsOn: string | null;
  startDate: string | null; endDate: string | null; website: string; splitCount: number; payerName: string; myShareCents: number | null; status: Status;
  variableAmount: boolean; amountMinCents: number | null; amountMaxCents: number | null;
  pauseUntil: string | null; commitmentEnd: string | null; cancelUrl: string;
  billingChannel: Channel; currency: Currency; annualPriceCents: number | null;
  sharedWith: string; anchorDate: string | null; priceEffectiveDate: string | null;
  inactiveFrom: string | null; inactiveUntil: string | null; statusEffectiveDate: string | null;
  logoKey: string | null; logoImageBase64: string | null;
  logoMimeType: string | null; logoSourceId: number | null;
  lastUsedOn: string | null;
};

export type AlertItem = { id: string; sub: Sub; title: string; detail: string; tone: "amber" | "red" | "blue" | "green"; date: Date };

export type SheetState =
  | { mode: "add"; presetDay: number | null; preset?: Preset; presetAmountCents?: number }
  | { mode: "edit"; sub: Sub }
  | null;

// ---- Cuenta, hogar e ICS (acciones nuevas del servidor propio) ----

export type User = {
  id: number | string;
  name: string;
  email: string;
  photoUrl: string | null;
  twoFactorEnabled?: boolean;
  /** D3: correo de la cuenta confirmado con código. */
  emailVerified?: boolean;
  /** D4: códigos de reserva sin usar (null sin dos pasos). */
  recoveryCodesLeft?: number | null;
};

export type HouseholdMember = {
  id: number | string;
  name: string;
  email: string;
  photoUrl: string | null;
  role: string | null;
  isMe: boolean;
};

export type Household = {
  id: number | string | null;
  name: string;
  members: HouseholdMember[];
  ownerId?: number | string | null;
  isOwner?: boolean;
  role?: string | null;
};

export type AuthResult = { sessionToken: string | null; user: User | null };
