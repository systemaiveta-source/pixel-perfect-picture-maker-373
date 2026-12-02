export type PlatformVisitor = {
  visitor_id: string;
  route: string;
  role: string;
  last_seen: string;
};

let currentVisitors: PlatformVisitor[] = [];
const listeners = new Set<(visitors: PlatformVisitor[]) => void>();

export function publishPlatformVisitors(visitors: PlatformVisitor[]) {
  currentVisitors = visitors;
  listeners.forEach((listener) => listener(currentVisitors));
}

export function getPlatformVisitors() {
  return currentVisitors;
}

export function subscribePlatformVisitors(listener: (visitors: PlatformVisitor[]) => void) {
  listeners.add(listener);
  listener(currentVisitors);
  return () => listeners.delete(listener);
}
