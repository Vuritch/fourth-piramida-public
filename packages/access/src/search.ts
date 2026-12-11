export const searchKinds = ["BOOKING", "PRODUCT", "PARTNER", "STATEMENT", "PAYMENT_REFERENCE", "LEDGER_ENTRY", "WALLET", "DISPUTE", "USER", "PAGE"] as const;
export type SearchKind = typeof searchKinds[number];
export type SearchResult = Readonly<{ kind: SearchKind; id: string; title: string; subtitle: string; href: string; snippet?: string; source?: string }>;
export const searchPermissions: Record<SearchKind, string> = {
  BOOKING: "bookings.view", PRODUCT: "tours.view", PARTNER: "partners.view", STATEMENT: "statements.view", PAYMENT_REFERENCE: "finance.view", LEDGER_ENTRY: "finance.view", WALLET: "wallet.view", DISPUTE: "disputes.view", USER: "OWNER", PAGE: "",
};

export function workspaceSearchPages(partner: boolean) {
  const common = [
    ["", "Overview", "Dashboard and workspace activity", "home dashboard الرئيسية نظرة عامة przegląd übersicht"],
    ["bookings", "Bookings", "Reservations, guests and vouchers", "reservation booking guest pax pickup hotel dispatch حجوزات حجز استقبال rezerwacje odbiór buchungen abholung"],
    ["products", "Tour Catalog", "Tours, tour time slots and availability", "tour product catalog trips رحلة رحلات كتالوج wycieczki katalog reisen"],
    [partner ? "wallet" : "wallets", partner ? "Wallet" : "Partner Wallets", "Wallet activity and funding", "wallet balance top up payout محفظة رصيد portfel guthaben"],
    ["finance", "Financial Ledger", "Ledger entries, payments and transfers", "finance ledger payment transfer مالية مدفوعات finanse zahlungen"],
    ["statements", "Statements", "Account statements and reconciliation", "invoice statement كشف حساب faktury abrechnungen"],
    ["disputes", "Disputes", "Support and resolution cases", "support ticket dispute نزاعات دعم spory streitfälle"],
    ["reports", "Reports", "Booking and financial reports", "report analytics تقارير raporty berichte"],
    ["team", "Users & Roles", "Team members and access roles", "user team role permission مستخدمين صلاحيات zespół benutzer"],
    ["notifications", "Notifications", "Your workspace notifications", "notification alert إشعارات powiadomienia benachrichtigungen"],
    ["settings", "Settings", "Workspace preferences and configuration", "setting configuration إعدادات ustawienia einstellungen"],
  ];
  const platform = [
    ["approvals", "Approval Queue", "Review bookings and requested changes", "approve review request changes موافقات طلب تغييرات zatwierdzenia freigaben"],
    ["pickups", "Pickup Logistics", "Daily pickups, hotels and driver dispatch", "pickup logistics hotel driver vehicle dispatch استقبال توصيل odbiór abholung"],
    ["readiness", "Readiness", "Tour Time Slot readiness and required documents", "readiness documents جاهزية مستندات"],
    ["partners", "Partners", "Agency profiles and contacts", "partner agency شريك شركاء partnerzy"],
    ["partner-groups", "Partner Groups", "Agency groups and catalog access", "partner group مجموعة شركاء"],
    ["booking-tags", "Booking Tags", "Operational booking tags", "booking tag وسم وسوم"],
    ["audit", "Audit Logs", "Workspace audit history", "audit history سجل تدقيق historia"],
    ["email-center", "Email Center", "Email templates and delivery", "email delivery بريد إلكتروني"],
  ];
  return [...common, ...(!partner ? platform : [])].map(([path, title, subtitle, keywords]) => ({ id: path || "overview", title: title!, subtitle: subtitle!, keywords: keywords!, href: partner ? `/partner${path ? `/${path}` : ""}` : `/${path}` }));
}
