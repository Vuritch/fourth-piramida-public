export const platformOverviewQueries = {
  approvals: "/api/platform/bookings/submitted?page=1&pageSize=5&queue=1",
  pickups: "/api/platform/bookings/pickup-desk?paged=1&limit=25",
  notifications: "/api/notifications?unreadOnly=true&limit=1",
  stats: "/api/platform/overview",
} as const;
