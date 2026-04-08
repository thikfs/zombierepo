export type UUID = string;

export type ServiceRow = {
  id: UUID;
  name: string;
  price: number;
  duration: number; // minutes
};

export type BookingStatus = "pending" | "confirmed" | "cancelled";

export type BookingRow = {
  id: UUID;
  service_id: UUID;
  customer_name: string;
  email: string;
  datetime: string; // ISO string
  status: BookingStatus;
};

export type AgentSettingsRow = {
  id: UUID;
  system_prompt: string;
  mode: string;
};

export type ChatHistoryRow = {
  id: UUID;
  session_id: string;
  messages: unknown; // stored as JSON
};

export type CreateBookingInput = {
  serviceId: UUID;
  customerName: string;
  email: string;
  datetime: string; // ISO string
};

