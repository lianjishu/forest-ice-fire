export const PROTOCOL_VERSION = 2 as const;

export const TICK_RATE_HZ = 60;
export const SNAPSHOT_RATE_HZ = 20;
export const INPUT_SEND_RATE_HZ = 30;

export const TICK_MS = 1000 / TICK_RATE_HZ;
export const SNAPSHOT_INTERVAL_TICKS = TICK_RATE_HZ / SNAPSHOT_RATE_HZ;
export const MAX_CATCH_UP_TICKS = 5;
export const MAX_LAG_MS = 250;
export const INPUT_GAP_TIMEOUT_MS = 250;
export const INPUT_BUFFER_SIZE = 8;
export const REMOTE_INTERPOLATION_MS = 100;
export const SNAPSHOT_BUFFER_TARGET_MS = 250;
export const SNAPSHOT_EXPIRY_MS = 500;
export const RECONNECT_GRACE_MS = 15_000;
export const RECONNECT_COUNTDOWN_MS = 3_000;

export const MAX_SOCKET_PAYLOAD_BYTES = 16 * 1024;
export const MAX_INPUT_PAYLOAD_BYTES = 2 * 1024;
export const MAX_ROOM_REQUEST_PAYLOAD_BYTES = 512;
export const MAX_INPUTS_PER_SECOND = 60;
export const INPUT_BUCKET_CAPACITY = 90;
export const ROOM_REQUESTS_PER_MINUTE = 10;
export const ROOM_CREATE_PER_MINUTE = 2;
export const MAX_CONNECTIONS_PER_IP = 4;
export const MAX_ROOMS_PER_IP = 2;
export const MAX_SCHEMA_ERRORS = 5;
export const SCHEMA_ERROR_WINDOW_MS = 10_000;

export const ROOM_CODE_LENGTH = 6;
export const MAX_DISPLAY_NAME_LENGTH = 24;
export const MAX_PLAYERS_PER_ROOM = 2;
export const MAX_LEVEL_ID_LENGTH = 48;
export const MAX_ROOM_ID_LENGTH = 64;

export const FIXED_POINT_SCALE = 256;
export const LOGIC_TILE_SIZE = 32;
export const COLLISION_GRID_CELL_SIZE = 128;
