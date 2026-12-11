/** Arabic defaults for Finance, Statements and Disputes. Saved company translations take precedence. */
export const financeArabicCopy: Readonly<Record<string,string>> = {
  "Showing the last loaded results.": "يتم عرض آخر نتائج تم تحميلها.",
  "Loading wallet action…": "جارٍ تحميل إجراء المحفظة…",
  "Customer payments are below the selling price": "مدفوعات العميل أقل من سعر البيع",
  "Customer payments exceed the selling price": "مدفوعات العميل تتجاوز سعر البيع",
  "Fourth Piramida collection differs from the expected amount": "يختلف تحصيل فورث بيراميدا عن المبلغ المتوقع",
  "Collection currency mismatch": "عملة التحصيل غير مطابقة",
  "Missing collection currency conversion": "تحويل عملة التحصيل مفقود",
  "Missing customer currency": "عملة العميل غير محددة",
  "Negative collection balance": "صافي التحصيل سالب",
  "The tour is Completed. This review affects financial posting only.": "اكتملت الرحلة. تؤثر هذه المراجعة على الترحيل المالي فقط.",
  "The tour is Completed. Review the finances before posting to the partner ledger.": "اكتملت الرحلة. راجع الحسابات قبل ترحيلها إلى سجل الشريك المالي.",
  "Financial Review Required": "مراجعة مالية مطلوبة",
  "Approval reason": "سبب الموافقة",
  "Approve and post finances": "الموافقة وترحيل الحسابات",
  "Correct the listed financial records before posting.": "صحح السجلات المالية المذكورة قبل الترحيل.",
  "Completion Error": "تعذر إتمام العملية",
  "Financial settlement posted to partner ledger.": "تم ترحيل التسوية المالية إلى سجل الشريك.",
  "Tour Completed": "اكتملت الرحلة",
  "Unable to complete booking.": "تعذر إتمام الحجز.",
  "Financial reviews unavailable": "المراجعات المالية غير متاحة",
  "Loading financial reviews…": "جارٍ تحميل المراجعات المالية…",
  "This historical payout display includes the consumed withdrawal hold. The original journal is unchanged.": "يتضمن عرض عملية السحب السابقة تسوية الأموال المحجوزة التي استُخدمت في السحب. لم يتغير السجل المالي الأصلي.",
  "Financial reviews": "المراجعات المالية",
  "Awaiting posting": "بانتظار الترحيل",
  "Review and post finances": "مراجعة وترحيل الحسابات",
  "Review booking finances": "مراجعة حسابات الحجز",
  "B2B entitlement": "المبلغ التعاقدي المستحق",
  "Recorded FP collections": "تحصيلات فورث بيراميدا المسجلة",
  "Expected FP collection": "تحصيل فورث بيراميدا المتوقع",
  "Settlement before transfers": "التسوية قبل التحويلات",
  "A positive settlement is owed by the partner. A negative settlement is owed to the partner before Wallet transfers.": "التسوية الموجبة مستحقة على الشريك، والسالبة مستحقة لصالحه، وذلك قبل تحويلات المحفظة.",
  "Load the current financial checks. Clean bookings will be posted; exceptions require a separate approval reason.": "تحميل الفحوصات المالية الحالية. تُرحّل الحجوزات المطابقة، وتتطلب الاستثناءات سبب موافقة منفصلًا.",
  "Outstanding Finance for selected period": "المستحقات المالية المتبقية للفترة المحددة",
  "Monthly Settlement": "التسوية الشهرية",
  "Unpaid tour charges for this month. Automatically transfers to Wallet at month-end.": "المبالغ المتبقية للرحلات عن هذا الشهر. تُحوّل تلقائياً إلى المحفظة بنهاية الشهر.",
  "Rules & Details": "الشروط والتفاصيل",
  "This is net unpaid debt, not gross sales or wallet balance.": "هذا هو صافي الدين غير المدفوع، ولا يمثل إجمالي المبيعات أو رصيد المحفظة.",
  "Wallet top-ups reduce older overdue balances first.": "شحن المحفظة يُسدد المديونيات الأقدم أولاً.",
  "This is remaining commercial debt, not historical sales or Wallet funds.": "هذا هو الدين التجاري المتبقي، ولا يمثل إجمالي المبيعات السابقة أو أموال المحفظة.",
  "Billing months use Africa/Cairo. Activity assigns monthly transfers to their original billing month; statements use actual posting dates in UTC.": "تُحسب أشهر الفوترة بتوقيت القاهرة. تُنسب التحويلات الشهرية في سجل النشاط إلى شهر الفاتورة الأصلي، بينما تستخدم الكشوف تاريخ الترحيل الفعلي بالتوقيت العالمي UTC.",
  "USD estimate unavailable. Native balances remain valid; configure missing exchange rates before settlement.": "التقدير بالدولار غير متاح. الأرصدة بعملاتها الأصلية صحيحة؛ يرجى إعداد أسعار الصرف المفقودة قبل التسوية.",
  "Finance credits are separate from outstanding debt": "الأرصدة المالية الدائنة منفصلة عن الديون المستحقة",
  "Eligible to transfer": "متاح للتحويل",
  "Unavailable or reserved": "غير متاح أو محجوز",
  "Withdrawal holds remain protected. A monthly bill that would consume them stays in Finance and retries after the hold is resolved or sufficient unreserved funds are added.": "تبقى أموال السحب المحجوزة محمية. إذا كانت الفاتورة الشهرية ستستهلكها، تظل في الحساب المالي وتُعاد محاولة ترحيلها بعد تسوية الحجز أو إضافة أموال غير محجوزة تكفي للسداد.",
  "No pending financial review records. Check unposted completions separately.": "لا توجد سجلات مراجعة مالية معلقة. راجع الحجوزات المكتملة التي لم تُرحّل ماليًا بشكل منفصل.",
  "Completed bookings awaiting financial posting": "حجوزات مكتملة تنتظر الترحيل المالي",
  "Missing commercial snapshot": "لقطة الشروط التجارية مفقودة",
  "Missing service end time": "وقت انتهاء الخدمة مفقود",
  "This count includes reviews and background retries. An empty review queue does not prove that every booking has posted.": "يشمل هذا العدد المراجعات وإعادة المحاولات في الخلفية. خلو قائمة المراجعة لا يعني أن جميع الحجوزات قد رُحّلت ماليًا.",
  "Statement period (UTC):": "فترة كشف الحساب بالتوقيت العالمي UTC:",
  "Statements use actual posting dates in UTC. Finance billing uses Africa/Cairo and may assign monthly transfers to their source month. The end date is exclusive at 00:00 UTC; choose the first day of the next month to include a full UTC month.": "تستخدم كشوف الحساب تواريخ الترحيل الفعلية بالتوقيت العالمي UTC، بينما تستخدم الفوترة توقيت القاهرة وقد تنسب التحويلات إلى شهرها الأصلي. تاريخ النهاية غير مشمول ويبدأ عند 00:00 UTC؛ اختر أول يوم من الشهر التالي لتضمين شهر كامل.",
  "Some credits were not eligible to transfer. Reserved, disputed, unverified or restricted funds remain unchanged.": "بعض الأرصدة غير مؤهلة للتحويل. لم تتغير الأموال المحجوزة أو محل الاعتراض أو غير الموثقة أو المقيدة.",
  "The booking changed. Reload and review its finances before approving.": "تغيّر الحجز. أعد تحميله وراجع حساباته قبل الموافقة.",
  "The collection amounts or financial terms changed. Review the updated finances before approving.": "تغيّرت مبالغ التحصيل أو الشروط المالية. راجع الحسابات المحدّثة قبل الموافقة.",
  "The withdrawal hold is no longer fully backed. Reconcile or top up the Wallet before starting a bank payment.": "لم تعد الأموال كافية لتغطية حجز السحب بالكامل. يرجى تسوية المحفظة أو شحنها قبل بدء التحويل البنكي.",
  "Negative Wallet Balance": "رصيد المحفظة سالب",
  "Your wallet balance is below zero. Please top up your Wallet to settle the outstanding balance. You can continue submitting bookings; monthly billing still applies.": "رصيد محفظتك أقل من صفر. يرجى شحن المحفظة لتسوية المبلغ المستحق. يمكنك الاستمرار في تقديم الحجوزات، وتظل الفوترة الشهرية سارية.",
  "You do not have permission to export this company's Finance history.": "ليست لديك صلاحية تصدير السجل المالي لهذه الشركة.",
  "Statement snapshot saved. Amounts reflect verified transactions for this period.": "تم حفظ لقطة كشف الحساب. تعكس المبالغ المعاملات الموثقة لهذه الفترة.",

  "Submit an inquiry or discrepancy regarding a booking, statement, or transaction for review.": "تقديم استفسار أو اعتراض بخصوص حجز أو كشف حساب أو معاملة للمراجعة.",

  "Submit a Dispute or Inquiry": "تقديم اعتراض أو استفسار",

  "Discussion & Messages": "المناقشة والرسائل",

  "Activity & History": "النشاط والسجل",

  "Supporting Documents": "المستندات الداعمة",

  "Overview & Claim": "نظرة عامة والمطالبة",

  "New Dispute / Inquiry": "اعتراض / استفسار جديد",

  "Review and resolve booking inquiries, charge reviews, and payment discrepancies": "مراجعة وحل استفسارات الحجوزات ومراجعات الرسوم وفروقات المدفوعات",

  "Disputes & Inquiries": "الاعتراضات والاستفسارات",

  "Total Charges Added:": "إجمالي الرسوم المضافة:",
  "Total Deductions:": "إجمالي الخصومات والسدادات:",
  "Net Period Activity:": "صافي حركة الفترة:",

  "Zero net balance across settled transactions.": "صافي الرصيد صفر عبر جميع المعاملات المسواة.",
  "Zero Net Balance": "صافي الرصيد صفر",
  "Zero net balance": "صافي الرصيد صفر",
  "Verified credit eligible for withdrawal in Wallets.": "رصيد موثق مؤهل للسحب في المحافظ.",
  "Unsettled tour balance under credit agreement.": "رصيد الرحلات غير المسوى بموجب اتفاقية الائتمان.",
  "Total verified commercial ledger credit.": "إجمالي الرصيد التجاري الدائن الموثق.",
  "Synchronize monthly statements": "مزامنة كشوف الحسابات الشهرية",
  "Synchronize dispute cases and messages": "مزامنة حالات الاعتراض والرسائل",
  "Settlement Status": "حالة التسوية",
  "Settled via offline wire transfer and bank proof.": "تمت التسوية عبر تحويل بنكي خارجي وإثبات بنكي.",
  "Select a partner to view monthly statements.": "اختر شريكًا لعرض الكشوفات الشهرية.",
  "Select currency": "اختر العملة",
  "Select a target record": "اختر سجلاً مستهدفاً",
  "Select a correction entry": "اختر قيد تصحيح",
  "Search by ref, guest or memo...": "بحث بالمرجع أو الضيف أو البيان...",
  "Clear search": "مسح البحث",
  "Resolving a case records a decision. Authorized ledger corrections or refunds are linked here.": "حسم الحالة يسجل قراراً. يتم ربط التصحيحات أو الاستردادات المصرح بها هنا.",
  "Reserved & Held": "محجوز ومعلق",
  "Refresh ledger and balance": "تحديث السجل والرصيد",
  "Reduces partner's outstanding balance": "يخفض الرصيد المستحق على الشريك",
  "Recorded period collections converted into statement currency": "التحصيلات المسجلة خلال الفترة محولة إلى عملة الكشف",
  "Receipt": "إيصال",
  "Provide reason for update (min 10 chars)...": "اذكر سبب التحديث (10 أحرف كحد أدنى)...",
  "Preview": "معاينة",
  "Platform owes partner": "المنصة مدينة للشريك",
  "Platform owed partner": "المنصة مدينة للشريك",
  "PDF": "ملف PDF",
  "Payment Routing": "مسار السداد",
  "Partner owes platform": "الشريك مدين للمنصة",
  "Partner owes more (liability)": "الشريك مدين بمبلغ إضافي (التزام)",
  "Partner owed platform": "الشريك مدين للمنصة",
  "Outstanding receivable balance due to platform.": "رصيد مستحق واجب السداد للمنصة.",
  "Optional memo or details...": "بيان أو تفاصيل اختيارية...",
  "Online Payment": "دفع إلكتروني",
  "No pending settlement obligations.": "لا توجد التزامات تسوية معلقة.",
  "Net Finance Credit": "صافي الرصيد الدائن",
  "Loading records…": "جاري تحميل السجلات…",
  "Linked to Ledger Correction Entry": "مرتبط بقيد تصحيح في السجل",
  "Linked to Existing Evidence": "مرتبط بدليل موجود",
  "Link Existing Payment Evidence or Split Receipt (Optional)": "ربط دليل دفع موجود أو إيصال مجزأ (اختياري)",
  "Leave blank to use this allocation amount": "اتركه فارغاً لاستخدام هذا المبلغ المخصص",
  "International Wire": "حوالة دولية",
  "Increases partner liability (due to FP)": "يزيد من التزامات الشريك (مستحق للمنصة)",
  "Increases partner ledger credit": "يزيد من رصيد الشريك في السجل",
  "IMG": "صورة",
  "Historical bookings reflect live context; financial amounts remain frozen.": "الحجوزات السابقة تعكس السياق المباشر؛ المبالغ المالية تبقى مجمدة.",
  "Held in booking escrow or pending audit verification.": "محتجز في حساب الضمان أو بانتظار التحقق من التدقيق.",
  "Guest Collections": "تحصيلات الضيوف",
  "FP owes partner (credit)": "المنصة مدينة للشريك (دائن)",
  "Finance data refreshed": "تم تحديث البيانات المالية",
  "Filter financial corrections by memo/ref...": "تصفية التصحيحات المالية بالبيان أو المرجع...",
  "Filter by reference…": "تصفية بالمرجع…",
  "Filter agencies...": "تصفية الوكالات...",
  "Fill balance": "ملء الرصيد",
  "e.g. Verified separate transfer on bank statement": "مثال: تحويل منفصل تم التحقق منه في كشف الحساب البنكي",
  "Due:": "المستحق:",
  "Dispute": "اعتراض",
  "Current Stage": "المرحلة الحالية",
  "Current Agency Finance Standing:": "الوضع المالي الحالي للوكالة:",
  "Credit Card": "بطاقة ائتمان",
  "Commercial ledger credit position calculated directly from immutable postings.": "رصيد الائتمان التجاري محسوب مباشرة من قيود السجل الثابتة.",
  "Cash Deposit": "إيداع نقدي",
  "Case Ownership & Financial Correction": "مسؤولية الحالة والتصحيح المالي",
  "Booking details were frozen at preparation. Collections awaiting conversion are excluded.": "تم تجميد تفاصيل الحجز عند الإعداد. التحصيلات بانتظار التحويل مستثناة.",
  "Bank Wire": "حوالة بنكية",
  "Bank Transfer": "تحويل بنكي",
  "Awaiting conversion": "بانتظار التحويل",
  "Available Credit": "الرصيد المتاح",
  "Authorized Financial Correction": "تصحيح مالي مصرح به",
  "All transactions and booking settlements are fully reconciled.": "تمت تسوية جميع المعاملات ومستحقات الحجوزات بالكامل.",
  "Agency Partner": "الوكالة الشريكة",
  "Activity outside this statement period is reflected in this balance.": "تنعكس العمليات خارج فترة هذا الكشف في هذا الرصيد.",
  "/3 min": "3 كحد أدنى",
  "/10 min": "10 كحد أدنى",
  "/10 chars min": "10 أحرف كحد أدنى",
  "{hours}h": "{hours} س",
  "Payments & Payouts (": "المدفوعات والمصروفات (",
  "Charges & Accruals (": "الرسوم والاستحقاقات (",
  "Sync Data": "مزامنة البيانات",
  "Booking Accrual": "استحقاق حجز",
  "Reversal": "إلغاء",
  "Adjustment": "تسوية",
  "Bank Payout": "صرف بنكي",
  "Money Transfer": "تحويل مالي",
  "Audited double-entry journal postings": "قيود يومية محاسبية مدققة",
  "Cash and wire money transfers": "التحويلات النقدية والبنكية الفعلية",
  "Unified chronological financial activity": "سجل زمني موحد للأنشطة والعمليات المالية",
  "Immutable double-entry ledger postings. Each entry represents an irreversible financial record that contributes to the partner's calculated net balance.": "قيود مالية غير قابلة للإلغاء في سجل القيد المزدوج، تؤثر مباشرة في صافي الرصيد المالي للشريك.",
  "Verified money movements through bank transfers and payment rails. These represent actual funds received from or disbursed to the partner, separate from booking accruals.": "حركات أموال فعلية عبر التحويلات البنكية ومسارات السداد، منفصلة عن استحقاقات الحجوزات المحاسبية.",
  "Verified immutable accounting record in PostgreSQL ledger": "قيد محاسبي ثابت وموثق في السجل المالي",
  "Reversal of Entry:": "عكس للقيد:",
  "Source Entity ID:": "معرّف الكيان المصدر:",
  "Source Type:": "نوع المصدر:",
  "Record UUID:": "معرّف السجل:",
  "Booking Paid from Wallet": "حجز مدفوع من المحفظة",
  "Finance Credit Moved to Wallet": "رصيد مالي محول إلى المحفظة",
  "Ledger Entry Reversal": "قيد عكسي لعملية سابقة",
  "Manual Adjustment (Credit)": "تسوية يدوية (دائن)",
  "Manual Adjustment (Debit)": "تسوية يدوية (مدين)",
  "No-Show Fee Charge": "رسوم عدم الحضور",
  "Cancellation Fee Charge": "رسوم إلغاء",
  "Commercial Partner Credit": "رصيد تجاري للشريك",
  "Guest Cash Collection Applied": "تحصيل نقدي من الضيوف مخصوم",
  "Booking B2B Charge": "رسوم الحجز B2B",
  "View Booking": "عرض الحجز",
  "Hide Details": "إخفاء التفاصيل",
  "Audit Details": "تفاصيل التدقيق",
  "Deducted from partner debt": "خُصمت من مديونية الشريك",
  "Added to partner debt": "أُضيفت إلى مديونية الشريك",
  "Back to Statements": "العودة إلى كشوف الحسابات",
  "Quick Shortcuts": "روابط سريعة",
  "Return to all statements directory": "العودة إلى دليل كشوف الحسابات لجميع الوكالات",
  "Open this partner's Financial Ledger": "فتح السجل المالي لهذه الوكالة",
  "Open this partner's Wallet": "فتح محفظة هذه الوكالة",
  "Search ledger memo, entry ID, or reference...": "ابحث في السجل بالبيان أو معرّف القيد أو المرجع...",
  "Search transfers by reference, note, or ID...": "ابحث في التحويلات بالمرجع أو الملاحظة أو المعرّف...",
  "Search activity by reference, memo, or ID...": "ابحث في الأنشطة بالمرجع أو البيان أو المعرّف...",
  "No double-entry accounting records match the current filter or search criteria.": "لا توجد قيود محاسبية مطابقة لمعايير البحث الحالية.",
  "No ledger journal entries found": "لا توجد قيود مسجلة في اليومية",
  "No offline bank wire transfers or cash payments have been recorded for this settlement account.": "لم يُسجل أي تحويل بنكي أو دفع نقدي لهذا الحساب بعد.",
  "No money transfers yet": "لا توجد تحويلات مالية بعد",
  "Completed bookings, cash collections, money transfers, and balance adjustments will appear here in chronological order.": "ستظهر هنا الحجوزات المكتملة والتحصيلات النقدية والتحويلات المالية والتسويات بترتيب زمني.",
  "No financial activity recorded yet": "لا توجد أنشطة مالية مسجلة بعد",
  "Adjustments & Reversals": "التسويات والإلغاءات",
  "Charges & Accruals": "الرسوم والاستحقاقات",
  "Ledger Entries": "قيود السجل المالي",
  "All Activity": "جميع الأنشطة",
  "Financial Activity & Ledger": "النشاط المالي وسجل القيود",
  "Accepting acknowledges the statement. Financial entries stay immutable; outstanding money and independent cases remain separate.": "القبول يقر بكشف الحساب. تبقى القيود المالية ثابتة، وتُتابع المبالغ المستحقة والحالات المستقلة بشكل منفصل.",
  "Case decision recorded. Check any linked financial correction.": "سُجل قرار الحالة. تحقق من أي تصحيح مالي مرتبط.",
  "Case investigation, evidence and recorded decisions": "التحقيق في الحالات والأدلة والقرارات المسجلة",
  "Finance payable credits": "أرصدة مالية مستحقة للشركاء",
  "Finance payment methods classify recorded transfers. Wallet receiving accounts and withdrawal routes are configured separately.": "تصنف طرق الدفع المالية التحويلات المسجلة. تُضبط حسابات استلام المحفظة ومسارات السحب بشكل منفصل.",
  "Investigate discrepancies, exchange evidence and record decisions. Financial corrections require separate authorized actions.": "حقق في الفروق وتبادل الأدلة وسجّل القرارات. تتطلب التصحيحات المالية إجراءات منفصلة ومصرحًا بها.",
  "No pending financial reviews were returned. This does not certify all payments or bookings.": "لا توجد مراجعات مالية معلقة في النتائج. هذا لا يعني تدقيق جميع المدفوعات والحجوزات.",
  "Record a case decision or request clarification with retained history.": "سجّل قرار الحالة أو اطلب توضيحًا مع الاحتفاظ بالتاريخ.",
  "Record the case decision and any agreed correction; money is handled separately": "سجّل قرار الحالة وأي تصحيح متفق عليه؛ تُعالج الأموال بشكل منفصل",
  "Recorded period collections converted into this statement currency": "تحصيلات الفترة المسجلة والمحوّلة إلى عملة هذا الكشف",
  "Submit discrepancy claims against bookings or statements, upload private evidence documents, and track case investigation.": "قدّم اعتراضًا على حجز أو كشف حساب، وأرفق أدلة محفوظة بشكل خاص، وتابع التحقيق.",
  "Zero closing net balance": "صافي الرصيد الختامي صفر",
  "Matching payment evidence already exists. Allocate its remaining amount, or verify a separate bank payment with a clear explanation. Do not credit the same receipt twice.": "يوجد دليل دفع مطابق. خصص المبلغ المتبقي منه أو تحقق من دفعة مستقلة مع توضيح السبب. لا تضف رصيدًا لنفس الإيصال مرتين.",
  "This payment has insufficient unallocated funds. Review its Wallet and Finance allocations.": "المبلغ غير المخصص من هذه الدفعة غير كافٍ. راجع تخصيصاتها للمحفظة والحساب المالي.",
  "The allocation exceeds the verified bank receipt.": "يتجاوز التخصيص مبلغ الإيصال البنكي المتحقق منه.",
  "This upload operation belongs to different evidence.": "عملية الرفع هذه تخص دليلًا مختلفًا.",
  "This operation belongs to a different case request.": "هذه العملية تخص طلب حالة مختلفًا.",
  "This operation belongs to another message.": "هذه العملية تخص رسالة أخرى.",
  "Viewing a linked message. Load latest conversation": "تُعرض رسالة مرتبطة. تحميل أحدث المحادثة",
  "Case controls could not be loaded.": "تعذر تحميل أدوات إدارة الحالة.",
  "Select bank evidence for this agency, currency and reference.": "اختر دليل دفع لهذه الوكالة والعملة والمرجع.",
  "Choose an active Admin with case resolution access.": "اختر مسؤولًا نشطًا لديه صلاحية حسم الحالات.",
  "The verified bank receipt total cannot be changed during allocation.": "لا يمكن تغيير إجمالي الإيصال البنكي المتحقق منه أثناء التخصيص.",
  "Use the Wallet withdrawal workflow to reserve eligible Finance credit and record the verified bank payout.": "استخدم مسار السحب في المحفظة لحجز الرصيد المالي المؤهل وتسجيل الصرف البنكي المتحقق منه.",
  "({value0})": "({value0})",
  "(Optional)": "(اختياري)",
  "(Required)": "(مطلوب)",
  "{value0} owes Fourth Piramida {value1} {value2}": "على {value0} سداد {value1} {value2} إلى فورث بيراميدا",
  "+ Prepare Statement": "+ إعداد كشف حساب",
  "Accept & Close": "قبول وإغلاق",
  "Accept & Close Statement": "قبول كشف الحساب وإغلاقه",
  "Accept & Finalize Statement": "قبول كشف الحساب واعتماده",
  "Accept & Resolve dispute": "قبول الاعتراض وحسمه",
  "Accepted formats: PDF, JPG, PNG, WEBP (Max 5MB). Files are stored privately with authorized access and retained evidence history.": "الصيغ المقبولة: PDF وJPG وPNG وWEBP، بحد أقصى 5 ميجابايت. تُحفظ الملفات بشكل خاص مع تقييد الوصول والاحتفاظ بسجل الأدلة.",
  "Accepted statements; payment tracked separately": "كشوف مقبولة؛ تُتابع المدفوعات بشكل منفصل",
  "Accepting this statement permanently closes the accounting period and locks all included ledger movements.": "قبول كشف الحساب يغلق فترة المراجعة، وتبقى القيود المالية محفوظة دون تعديل.",
  "Account Scope:": "نطاق الحساب:",
  "Account Settled": "رصيد الحساب متعادل",
  "Accounting Ledger": "السجل المحاسبي",
  "Accruals (": "الاستحقاقات (",
  "Actions": "الإجراءات",
  "Active (": "نشط (",
  "Active Claims": "المطالبات النشطة",
  "Active Only": "النشطة فقط",
  "AD": "بالغين",
  "Adjustment Direction": "اتجاه التسوية",
  "Adjustments (": "التعديلات (",
  "Adults (once per booking)": "البالغون، مرة واحدة لكل حجز",
  "Advanced Accounting & Audit Trail": "المحاسبة المتقدمة وسجل التدقيق",
  "Agencies": "الوكالات",
  "agencies owing Finance balances": "وكالات عليها مديونية مالية",
  "agencies registered": "وكالات مسجلة",
  "Agency": "الوكالة",
  "Agency Commercial Disputes & Claims": "اعتراضات الوكالة ومطالباتها التجارية",
  "Agency Settlement Directory": "دليل حسابات الوكالات",
  "All": "الكل",
  "All (": "الكل (",
  "All Agencies (": "جميع الوكالات (",
  "All Agency Partners": "جميع الوكالات الشريكة",
  "All completed bookings have clean financial ledger allocations and verified collection records.": "لا توجد حجوزات مكتملة في قائمة المراجعات المالية المعلقة.",
  "All Items": "جميع البنود",
  "All Partners (Platform Overview)": "جميع الشركاء، نظرة عامة للمنصة",
  "All Partner Accounts": "جميع حسابات الشركاء",
  "Partner Profile": "ملف الشريك",
  "All Records": "جميع السجلات",
  "All Travel Agency Partners": "جميع وكالات السفر الشريكة",
  "Allocation": "التخصيص",
  "and To to": "وتاريخ النهاية إلى",
  "Ask the travel agency to provide supporting documents or clarification": "اطلب من الوكالة مستندات داعمة أو توضيحًا",
  "Assigned Admin": "المسؤول من الإدارة",
  "Audit Events (": "أحداث التدقيق (",
  "Audit Hold": "تعليق للمراجعة",
  "Audit Lifecycle (": "سجل الإجراءات (",
  "Audit Memo & ID": "ملاحظة التدقيق والمعرّف",
  "Audit Note / Explanation": "ملاحظة التدقيق أو التوضيح",
  "Audit Reason": "سبب التدقيق",
  "Authoritative Action & Adjudication": "إجراء الإدارة وقرارها",
  "Awaiting Review": "بانتظار المراجعة",
  "balance": "الرصيد",
  "Balance reconciled with an immutable audit record. Original balances and ledger preserved.": "تمت مطابقة الرصيد بسجل تدقيق ثابت مع الاحتفاظ بالأرصدة والقيود الأصلية.",
  "Balance unavailable": "الرصيد غير متاح",
  "Balances are segregated strictly by currency and calculated directly from immutable ledger postings.": "تُفصل الأرصدة حسب العملة وتُحسب من القيود المالية المحفوظة دون تعديل.",
  "Bank evidence could not be loaded. Reload before allocating an existing receipt.": "تعذر تحميل أدلة الدفع البنكي. أعد التحميل قبل تخصيص إيصال موجود.",
  "Bank payment evidence and allocation": "دليل الدفع البنكي وتخصيصه",
  "Bank wire / invoice ref": "مرجع التحويل البنكي أو الفاتورة",
  "Billing Terms & Overdue Aging": "شروط السداد وأعمار المديونية",
  "Booking Allocation": "ربط المبلغ بحجز",
  "Booking Context": "بيانات الحجز",
  "Booking details were saved at preparation. Collections are recorded period receipts; amounts awaiting conversion are excluded.": "حُفظت بيانات الحجز عند إعداد الكشف. التحصيلات هي المبالغ المسجلة خلال الفترة، وتُستبعد المبالغ التي تنتظر تحويل العملة.",
  "Booking Record": "سجل الحجز",
  "Booking Reference": "مرجع الحجز",
  "Booking:": "الحجز:",
  "booking(s) flagged for audit review": "حجوزات تتطلب مراجعة مالية",
  "Capabilities:": "الصلاحيات:",
  "Case agency": "وكالة الحالة",
  "Case Concluded: Dispute Accepted & Resolved": "الحالة محسومة: تم قبول الاعتراض",
  "Case Concluded: Dispute Claim Rejected": "الحالة محسومة: تم رفض المطالبة",
  "Case ownership and financial correction": "مسؤول الحالة والتصحيح المالي",
  "Case update failed. Reload the case to check its outcome before retrying.": "تعذر تحديث الحالة. أعد تحميلها للتحقق من النتيجة قبل إعادة المحاولة.",
  "Cash collected from guests on-site by Fourth Piramida": "مبالغ حصلتها فورث بيراميدا من الضيوف في موقع الخدمة",
  "Cash received from guests": "مبالغ مستلمة من الضيوف",
  "chars min": "أحرف كحد أدنى",
  "CHD": "أطفال",
  "CH": "أطفال",
  "Children (once per booking)": "الأطفال، مرة واحدة لكل حجز",
  "Choose an accounting period from the list on the left to inspect the monthly excursion breakdown, ledger lines, audit events, and closure actions.": "اختر فترة محاسبية من القائمة لعرض الرحلات والقيود والأحداث وإجراءات إغلاق المراجعة.",
  "Choose an agency from the partner scope selector above to inspect currency balances, verify payments, or post double-entry ledger adjustments.": "اختر وكالة من محدد النطاق لعرض أرصدتها حسب العملة والتحقق من المدفوعات وتسجيل التعديلات المحاسبية.",
  "Choose payment method": "اختر طريقة الدفع",
  "Claim & Resolution": "المطالبة والقرار",
  "Click to view primary balance in this currency": "انقر لعرض الرصيد الرئيسي بهذه العملة",
  "Closed & Finalized": "مغلق ومعتمد",
  "Closing Balance": "الرصيد الختامي",
  "Closing Balance:": "الرصيد الختامي:",
  "Closing Net Balance": "صافي الرصيد الختامي",
  "Closing:": "الختامي:",
  "Code:": "الرمز:",
  "Collections": "التحصيلات",
  "Collections & Cash": "التحصيلات والنقد",
  "Commercial adjudication & binding claim settlements": "التحقيق في الحالات والقرارات المسجلة",
  "Commercial Dispute Resolution Hub": "مركز حسم الاعتراضات التجارية",
  "Commercial Finance & Statements": "الحسابات المالية وكشوف الحساب",
  "Commercial Review & Claims": "المراجعات والمطالبات التجارية",
  "Company Financial Position": "المركز المالي للشركة",
  "Company Settlement Ledger": "السجل المالي للشركة",
  "Completed bookings across all partner agencies with collection variances or audit holds.": "الحجوزات المكتملة لدى الوكالات التي بها فروق تحصيل أو تعليق للمراجعة.",
  "Conclude investigation with binding acceptance and settlement terms": "سجّل قرار التحقيق والتصحيح المتفق عليه؛ تُعالج حركة المال بشكل منفصل",
  "Configured payment methods for partner settlements, wallet top-ups, and agency payouts.": "طرق الدفع المهيأة لتسجيل التحويلات المالية؛ إعدادات حسابات استلام المحفظة منفصلة.",
  "Confirm Adjustment Reversal": "تأكيد عكس التعديل",
  "Confirm Statement Void": "تأكيد إلغاء كشف الحساب",
  "Confirm Transfer Reversal": "تأكيد عكس التحويل",
  "Contextual Messages": "مراسلات السجل",
  "Copy Case ID": "نسخ معرّف الحالة",
  "Copy Dispute ID": "نسخ معرّف الاعتراض",
  "Copy Partner ID": "نسخ معرّف الشريك",
  "Copy Partner UUID": "نسخ المعرّف الفريد للشريك",
  "Corrected At": "تاريخ التصحيح",
  "Corrected By": "صححه",
  "Corrected closing balance": "الرصيد الختامي المصحح",
  "Correction ID": "معرّف التصحيح",
  "Correction Reason": "سبب التصحيح",
  "Create a reasoned debit or credit entry on the partner account.": "سجّل قيدًا مسببًا بالخصم أو الإضافة في حساب الشريك.",
  "Credit": "رصيد دائن",
  "Credit Partner": "إضافة لصالح الشريك",
  "Credit Partner Adjustment": "تعديل دائن لصالح الشريك",
  "Credit Payable": "رصيد مستحق للشريك",
  "Currency Code": "رمز العملة",
  "Currency Positions": "الأرصدة حسب العملة",
  "Current Month (completed UTC days)": "الشهر الحالي، الأيام المكتملة بتوقيت UTC",
  "Customer Collection": "تحصيل من العميل",
  "Daily Debt & Collections Desk": "متابعة المديونية والتحصيلات اليومية",
  "Date": "التاريخ",
  "Debit Partner": "تحميل مبلغ على الشريك",
  "Debit Partner Adjustment": "تعديل مدين على الشريك",
  "Debtors (": "المدينون (",
  "Decision recorded": "تم تسجيل القرار",
  "Decline the discrepancy claim with documented contractual justification": "ارفض المطالبة مع توضيح السبب التعاقدي",
  "Describe the contractual or financial discrepancy with specific figures and dates...": "اشرح الفرق التعاقدي أو المالي بمبالغ وتواريخ محددة...",
  "Detailed Explanation & Discrepancy": "شرح تفصيلي للفرق",
  "Details & Receipt": "التفاصيل والإيصال",
  "Direct Case Discussion": "مناقشة الحالة",
  "Dispatches commercial credit surplus or commission earnings from Fourth Piramida to the agency.": "تُسجل المدفوعات الخارجة للشريك عبر مسار السحب المعتمد.",
  "Dispute Claim & Details": "المطالبة وتفاصيلها",
  "Dispute Detail Navigation": "التنقل في تفاصيل الاعتراض",
  "Dispute file could not be retrieved.": "تعذر تحميل ملف الاعتراض.",
  "Dispute registered for Platform Admin investigation.": "سُجل الاعتراض لتحقيق الإدارة.",
  "Dispute registered successfully and linked to the target record.": "سُجل الاعتراض ورُبط بالسجل المعني بنجاح.",
  "Dispute Statement": "الاعتراض على كشف الحساب",
  "Dispute status updated with an audited timeline event.": "تم تحديث حالة الاعتراض مع تسجيل الإجراء في التاريخ.",
  "Dispute Subject": "موضوع الاعتراض",
  "Dispute this transfer": "الاعتراض على هذا التحويل",
  "Disputed": "محل اعتراض",
  "disputed periods": "فترات محل اعتراض",
  "Disputing this statement notifies Fourth Piramida administrators to review and resolve the discrepancy.": "يُخطر الاعتراض على هذا الكشف إدارة فورث بيراميدا لمراجعة الفرق وحسمه.",
  "Download": "تنزيل",
  "Download Evidence File": "تنزيل ملف الدليل",
  "Drafts": "المسودات",
  "Due": "المستحق",
  "e.g. Overcharged excursion transfer fee on BK-2026-0089": "مثال: زيادة في رسوم النقل للحجز BK-2026-0089",
  "Each statement covers exactly one currency.": "كل كشف حساب يخص عملة واحدة فقط.",
  "EGP": "جنيه مصري",
  "Eligibility and reservation workflow": "مسار التحقق من الأهلية وحجز المبلغ",
  "Entry Type": "نوع القيد",
  "EUR": "يورو",
  "Evidence document stored privately and attached.": "حُفظ مستند الدليل بشكل خاص وأُرفق بالحالة.",
  "Evidence Documents (": "مستندات الأدلة (",
  "Excursion / Tour": "الرحلة",
  "Excursion Breakdown (": "تفصيل الرحلات (",
  "Executive monthly closing statements with complete excursion breakdowns, passenger counts, hotel pickups, guest cash collections, and immutable ledger balance audits.": "كشوف شهرية تتضمن الرحلات وأعداد المسافرين وبيانات الاستلام والتحصيلات المسجلة والقيود المحاسبية.",
  "Explain how you verified a genuinely separate payment. This is not permission to credit the same receipt again.": "اشرح كيف تحققت من وجود دفعة مستقلة بالفعل. لا يسمح ذلك بإضافة رصيد ثانٍ لنفس الإيصال.",
  "Explain why this adjustment is being made...": "اشرح سبب هذا التعديل...",
  "Export Excel / CSV": "تصدير Excel أو CSV",
  "Fill full balance": "استخدام كامل الرصيد",
  "Filter by hotel, excursion, room #, ref…": "تصفية بالفندق أو الرحلة أو الغرفة أو المرجع...",
  "Finalized": "معتمد",
  "Finance credit paid to bank": "رصيد مالي مدفوع إلى البنك",
  "Finance overview unavailable.": "النظرة المالية العامة غير متاحة.",
  "Finance receivables by currency": "المبالغ المالية المستحقة حسب العملة",
  "Financial correction": "التصحيح المالي",
  "Financial Ledger": "السجل المالي",
  "Financial Operations & Ledger": "العمليات المالية والسجل",
  "Find an existing financial correction": "البحث عن تصحيح مالي موجود",
  "Flagged Reviews": "المراجعات المطلوبة",
  "Formal audit in progress": "المراجعة جارية",
  "Formal binding decision recorded.": "تم تسجيل قرار الحالة. تحقق من أي تصحيح مالي مرتبط.",
  "Formal commercial discrepancy investigations, evidence adjudication, partner requests, and binding settlement decisions.": "التحقيق في الفروق وتبادل الأدلة وتسجيل القرارات. تتطلب التصحيحات المالية إجراءات منفصلة ومصرحًا بها.",
  "Fourth Piramida owes {value0} {value1} {value2}": "على فورث بيراميدا سداد {value1} {value2} إلى {value0}",
  "Fourth Piramida owes Partner": "مبلغ مستحق للشريك من فورث بيراميدا",
  "FP owed Partner": "مبلغ كانت فورث بيراميدا مدينة به للشريك",
  "FP owes more": "زيادة في المستحق على فورث بيراميدا",
  "Freeze accounting movements and excursions for a completed UTC period in one currency.": "احفظ حركات الحساب وبيانات الرحلات لفترة مكتملة بتوقيت UTC وعملة واحدة.",
  "From UTC (Inclusive)": "من UTC، شامل",
  "Frozen Line Count": "عدد القيود المحفوظة",
  "Frozen Lines Total": "إجمالي القيود المحفوظة",
  "Frozen monthly accounting statement or period balance": "كشف محاسبي شهري محفوظ أو رصيد فترة",
  "Fully settled period": "فترة تمت مراجعتها وقبولها",
  "GBP": "جنيه إسترليني",
  "General Account": "الحساب العام",
  "Global": "عام",
  "Guest": "الضيف",
  "Hide Advanced Tools": "إخفاء الأدوات المتقدمة",
  "Historical statement: booking details are live context, not an original snapshot. Financial lines remain frozen.": "كشف قديم: بيانات الحجز المعروضة حالية وليست نسخة تاريخية أصلية. تبقى القيود المالية محفوظة دون تعديل.",
  "Immutable Double-Entry Ledger": "سجل القيد المزدوج المحفوظ",
  "Immutable double-entry ledger postings, technical journal entries, and system audit checks.": "قيود محاسبية ثابتة وإدخالات دفتر اليومية وفحوص النظام.",
  "Inactive": "غير نشط",
  "Incoming Partner Payment": "دفعة واردة من الشريك",
  "Incoming payment": "دفعة واردة",
  "Increases partner credit (Fourth Piramida owes partner). Use for goodwill credits, fee reversals, or promotional allowances.": "يزيد الرصيد لصالح الشريك. يُستخدم للتعويضات المعتمدة أو عكس الرسوم أو المزايا الترويجية.",
  "Increases partner liability (partner owes Fourth Piramida). Use for fee charges, dispute resolutions, or unpaid costs.": "يزيد المبلغ المستحق على الشريك. يُستخدم للرسوم والتصحيحات المعتمدة والتكاليف غير المدفوعة.",
  "Independent cases investigate records. Statement review is a separate workflow. Case decisions do not automatically move money or close statements.": "تختص الحالات المستقلة بالتحقيق في السجلات. مراجعة كشف الحساب مسار منفصل. لا تحرك قرارات الحالات الأموال أو تغلق كشوف الحساب تلقائيًا.",
  "Individual transaction line inside a frozen monthly statement": "حركة منفردة داخل كشف حساب شهري محفوظ",
  "INF": "رضّع",
  "Infants (once per booking)": "الرضّع، مرة واحدة لكل حجز",
  "Inspect": "فحص",
  "Inspect →": "فحص ←",
  "Inspect linked correction": "فحص التصحيح المرتبط",
  "Inspect target record": "فحص السجل المعني",
  "Internal": "داخلي",
  "Internal Admin Evidence": "دليل داخلي للإدارة",
  "Issue for Partner Review": "إرسال لمراجعة الشريك",
  "Issue Statement": "إصدار كشف الحساب",
  "Issue Statement for Partner Review": "إصدار كشف الحساب لمراجعة الشريك",
  "Issued": "صادر",
  "items)": "بنود)",
  "Last case action": "آخر إجراء على الحالة",
  "Leave blank to use this allocation amount. Enter a larger verified total only when splitting the actual receipt.": "اتركه فارغًا لاستخدام مبلغ هذا التخصيص. أدخل إجماليًا أكبر فقط عند تقسيم إيصال فعلي تم التحقق منه.",
  "Ledger": "السجل",
  "Ledger Entry ID": "معرّف القيد المالي",
  "Ledger records are immutable. Reversing this manual adjustment will create an equal and opposite entry that restores the previous balance.": "القيود المالية لا تُعدل. عكس هذا التعديل ينشئ قيدًا مساويًا ومعاكسًا لإلغاء أثره.",
  "Ledger records are immutable. Reversing this transfer will create an exact opposite balancing posting to neutralize its financial impact.": "القيود المالية لا تُعدل. عكس هذا التحويل ينشئ قيدًا معاكسًا لإلغاء أثره المالي.",
  "Legacy Finance payout record; Wallet withdrawals have a separate category": "سجل صرف مالي قديم؛ لسحوبات المحفظة فئة منفصلة",
  "Link financial correction": "ربط التصحيح المالي",
  "Loading agencies...": "جارٍ تحميل الوكالات...",
  "Loading records": "جارٍ تحميل السجلات",
  "Loading reviews": "جارٍ تحميل المراجعات",
  "Loading statements…": "جارٍ تحميل كشوف الحساب...",
  "Loading transfers...": "جارٍ تحميل التحويلات...",
  "Manage multi-currency partner balances, payments, payouts, and immutable double-entry ledger audits.": "إدارة أرصدة الشركاء حسب العملة والمدفوعات والسحوبات والقيود المالية المحفوظة.",
  "Mandatory receipt upload": "إرفاق الإيصال إلزامي",
  "Mandatory reference / wire code": "مرجع التحويل إلزامي",
  "Manual Adjustment": "تعديل يدوي",
  "Manual adjustment reversed by a separate balancing ledger entry.": "عُكس التعديل اليدوي بقيد محاسبي معاكس منفصل.",
  "Manual financial adjustment posted as an immutable ledger entry.": "سُجل التعديل المالي اليدوي كقيد ثابت.",
  "Manual Ledger Adjustment": "تعديل يدوي في السجل",
  "Mark case as under formal investigation by Fourth Piramida finance": "بدء التحقيق المالي الرسمي في الحالة",
  "Memo": "ملاحظة",
  "Memo / Ref": "الملاحظة أو المرجع",
  "Memo:": "الملاحظة:",
  "Method": "الطريقة",
  "Method:": "الطريقة:",
  "Min 10 characters": "10 أحرف على الأقل",
  "Min 3 characters": "3 أحرف على الأقل",
  "Min. 10 characters": "10 أحرف على الأقل",
  "Monthly Billing Statements & Excursion Invoices": "كشوف الفواتير الشهرية وتفاصيل الرحلات",
  "Monthly excursion accounting freezes & partner settlements": "كشوف شهرية محفوظة ومراجعة حسابات الشركاء",
  "Monthly freezes in all currencies": "كشوف شهرية بجميع العملات",
  "Monthly Partner Statements & Reconciliation": "كشوف حسابات الشركاء الشهرية ومطابقتها",
  "Movement Type": "نوع الحركة",
  "Net credit is subject to verification, reservations and holds. Check Wallet for eligible withdrawal amounts.": "يخضع صافي الرصيد للتحقق والحجوزات المالية والتعليقات. تحقق في المحفظة من المبلغ المؤهل للسحب.",
  "Net Finance credit": "صافي الرصيد المالي الدائن",
  "Net Financial Position": "صافي المركز المالي",
  "Net Amount": "المبلغ الصافي",
  "Net Movement": "صافي الحركة",
  "Statement Awaiting Your Review": "كشف الحساب بانتظار مراجعتك",
  "Review the totals and excursion bookings below to accept or dispute.": "راجع الإجماليات وحجوزات الرحلات أدناه للقبول أو تقديم اعتراض.",
  "Draft Statement Ready for Issue": "مسودة كشف الحساب جاهزة للإصدار",
  "Issue this statement for partner review or void it to make corrections.": "أصدر كشف الحساب لمراجعة الشريك أو قم بإلغائه لإجراء تصحيحات.",
  "Statement Disputed by Partner": "كشف الحساب معترض عليه من الشريك",
  "Record a dispute resolution note to allow the partner to review again.": "سجل ملاحظة حل النزاع لإتاحة مراجعة كشف الحساب للشريك مجدداً.",
  "Finished reviewing bookings?": "هل انتهيت من مراجعة الحجوزات؟",
  "Accept to finalize the statement or dispute if any line item needs adjustment.": "اقبل لاعتماد كشف الحساب نهائياً أو اعترض إذا كان أي بند يتطلب تعديلاً.",
  "New verified payment": "دفعة جديدة تم التحقق منها",
  "No attachments submitted for this case.": "لم تُرفق مستندات بهذه الحالة.",
  "No Balance Records Yet": "لا توجد أرصدة مسجلة بعد",
  "No disputes found": "لا توجد اعتراضات مطابقة",
  "No excursion records found matching your filter.": "لا توجد رحلات تطابق التصفية.",
  "No financial movements or tour booking charges have been posted for this account.": "لم تُسجل حركات مالية أو رسوم حجوزات لهذا الحساب.",
  "No Financial Reviews Pending": "لا توجد مراجعات مالية معلقة",
  "No ledger journal entries found.": "لا توجد قيود يومية مطابقة.",
  "No ledger postings recorded within this period.": "لا توجد قيود مالية خلال هذه الفترة.",
  "No money transfers found matching the criteria.": "لا توجد تحويلات تطابق المعايير.",
  "No net Finance debt": "لا يوجد صافي مديونية مالية",
  "No Partner Agencies Found": "لم يُعثر على وكالات شريكة",
  "No partner travel agencies match the current filter or search query.": "لا توجد وكالات سفر تطابق التصفية أو البحث الحالي.",
  "No pending reviews": "لا توجد مراجعات معلقة",
  "No statements found matching the criteria.": "لا توجد كشوف حساب تطابق المعايير.",
  "No timeline events logged.": "لا توجد أحداث مسجلة في التاريخ.",
  "No travel agencies match your search.": "لا توجد وكالات سفر تطابق البحث.",
  "No travel agency partners found matching your search.": "لا توجد وكالات شريكة تطابق البحث.",
  "No workflow review events recorded yet.": "لم تُسجل إجراءات مراجعة بعد.",
  "Note": "ملاحظة",
  "Booking Note": "ملاحظة الحجز",
  "Note:": "ملاحظة:",
  "Note: “": "ملاحظة: «",
  "Notes & Ref": "الملاحظات والمرجع",
  "Offline deposit submitted for Wallet review": "طلب إيداع للمحفظة بانتظار المراجعة",
  "One received payment can be split between Finance and Wallet. Select its existing evidence to allocate the remaining funds; the same money cannot be credited twice.": "يمكن تقسيم دفعة مستلمة واحدة بين الحساب المالي والمحفظة. اختر دليلها الموجود لتخصيص المتبقي؛ لا يمكن إضافة نفس المال مرتين.",
  "Open a separate case": "فتح حالة منفصلة",
  "Open Booking Detail": "فتح تفاصيل الحجز",
  "Open Claim": "فتح مطالبة",
  "Open Commercial Dispute": "فتح اعتراض تجاري",
  "Open Dispute": "فتح اعتراض",
  "Open independent case": "فتح حالة مستقلة",
  "Open Ledger": "فتح السجل",
  "Open New Dispute": "فتح اعتراض جديد",
  "Open Wallet →": "فتح المحفظة ←",
  "Open Wallet Desk": "فتح إدارة المحفظة",
  "Open Wallet withdrawals": "فتح سحوبات المحفظة",
  "Opened by": "فتحها",
  "Opening balance": "الرصيد الافتتاحي",
  "Opening Balance": "الرصيد الافتتاحي",
  "Opening...": "جارٍ الفتح...",
  "Operational B2B travel partners": "شركاء السفر التجاريون",
  "Operational tour reservations, passenger counts, or tour fees": "حجوزات الرحلات وأعداد المسافرين أو رسوم الرحلة",
  "Optional memo": "ملاحظة اختيارية",
  "Optional receipt": "إيصال اختياري",
  "Original Closing Balance": "الرصيد الختامي الأصلي",
  "Other Currencies:": "عملات أخرى:",
  "Outgoing Agency Payout": "صرف مبلغ للوكالة",
  "Outstanding Balance Due": "الرصيد المستحق للسداد",
  "Partner": "الشريك",
  "Partner Agency Directory": "دليل الوكالات الشريكة",
  "Partner Bank Payment": "دفعة بنكية من الشريك",
  "Partner Center": "مركز الشريك",
  "Partner Finance Navigation": "التنقل في حسابات الشريك",
  "Partner owed FP": "مبلغ كان مستحقًا على الشريك",
  "Partner owes Fourth Piramida": "مبلغ مستحق على الشريك لفورث بيراميدا",
  "Partner owes more": "زيادة في المستحق على الشريك",
  "Partner Paid FP": "دفعة واردة من الشريك",
  "Partner Payment": "دفعة الشريك",
  "Partner payment posted successfully to the immutable ledger.": "سُجلت دفعة الشريك في السجل المالي بنجاح.",
  "Partner Payments only": "دفعات الشركاء فقط",
  "Partner Payout": "صرف للشريك",
  "Partner payout posted successfully to the immutable ledger.": "سُجل المبلغ المصروف للشريك في السجل المالي بنجاح.",
  "Partner Payouts only": "المبالغ المصروفة للشركاء فقط",
  "Partner Scope:": "نطاق الشريك:",
  "Partner Settlement Account": "حساب الشريك المالي",
  "Partner Settlement Accounts": "الحسابات المالية للشركاء",
  "Partner Statement Scope:": "نطاق كشف حساب الشريك:",
  "Pax": "مسافرون",
  "Pax / Travelers": "عدد المسافرين",
  "Payment": "دفعة",
  "Payment Method": "طريقة الدفع",
  "Payments (": "الدفعات (",
  "Payments & Payouts": "المدفوعات والمبالغ المصروفة",
  "Payout": "صرف",
  "Payouts (": "المبالغ المصروفة (",
  "Pending agency clarification": "بانتظار توضيح الوكالة",
  "Pending Financial Reviews on Confirmed Bookings (": "مراجعات مالية معلقة للحجوزات المؤكدة (",
  "Pending Review": "بانتظار المراجعة",
  "Period End UTC Exclusive": "نهاية الفترة بتوقيت UTC، غير شاملة",
  "Period Start UTC": "بداية الفترة بتوقيت UTC",
  "Period Totals (": "إجماليات الفترة (",
  "Platform Audit & Financial Reviews Queue": "قائمة المراجعات المالية للمنصة",
  "Platform Audit Queue": "قائمة مراجعات المنصة",
  "Platform Overview Navigation": "التنقل في نظرة المنصة العامة",
  "Platform Payout": "مبلغ مصروف من المنصة",
  "Platform-wide dispute queue": "قائمة اعتراضات المنصة",
  "Post": "تسجيل",
  "Post Adjustment": "تسجيل التعديل",
  "Post Adjustment Reversal": "تسجيل عكس التعديل",
  "Post Manual Adjustment": "تسجيل تعديل يدوي",
  "Post Reversal": "تسجيل قيد عكسي",
  "Posted At": "وقت التسجيل",
  "Posted Date UTC": "تاريخ التسجيل بتوقيت UTC",
  "Posted Wallet credit, debit, transfer or recovery": "إضافة أو خصم أو تحويل أو استرداد مسجل في المحفظة",
  "Prepare Monthly Statement": "إعداد كشف حساب شهري",
  "Prepare Statement": "إعداد كشف الحساب",
  "Prepared (Draft)": "مُعدّ كمسودة",
  "Prepared Drafts": "المسودات المعدّة",
  "Preserve the original statement and record the corrected closing balance from its opening balance and frozen lines. A reason is required.": "احتفظ بالكشف الأصلي وسجّل الرصيد الختامي المصحح المحسوب من الرصيد الافتتاحي والقيود المحفوظة. يجب توضيح السبب.",
  "Preview Image": "معاينة الصورة",
  "Previous Full Month": "الشهر السابق كاملًا",
  "Provide an explanation for this workflow action...": "اشرح سبب هذا الإجراء...",
  "Provide requested clarification and evidence to the platform admin": "قدّم التوضيح والدليل المطلوبين إلى الإدارة",
  "Quarter to Date": "الربع الحالي حتى تاريخه",
  "Quick Date Presets": "فترات جاهزة",
  "Rationale or instructions (minimum 10 characters)...": "السبب أو التعليمات، 10 أحرف على الأقل...",
  "Ready for platform issue": "جاهز للإصدار من الإدارة",
  "Ready to upload on post": "جاهز للرفع عند التسجيل",
  "Reason for adjustment reversal (min 10 characters)...": "سبب عكس التعديل، 10 أحرف على الأقل...",
  "Reason for case update": "سبب تحديث الحالة",
  "Reason for reversing this transfer (min 10 characters)...": "سبب عكس هذا التحويل، 10 أحرف على الأقل...",
  "Receipt Proof": "إيصال الإثبات",
  "Receipt Verification:": "التحقق من الإيصال:",
  "Receivable Outstanding": "مبلغ مستحق للتحصيل",
  "Recent Activity & Transfers": "النشاط والتحويلات الأخيرة",
  "Reconcile balance": "مطابقة الرصيد",
  "Record": "تسجيل",
  "Record a formal binding decision or request clarification with audited lifecycle notes.": "سجّل قرار الحالة أو اطلب توضيحًا مع الاحتفاظ بالتاريخ.",
  "Record a request for further Admin review without changing money or erasing the previous decision": "سجّل طلب مراجعة إضافية من الإدارة دون تغيير الأموال أو محو القرار السابق",
  "Record a verified Finance payment. For payouts use Wallet withdrawals. Wallet funding does not settle Finance debt.": "سجّل دفعة مالية تم التحقق منها. استخدم سحوبات المحفظة للصرف. تمويل المحفظة لا يسدد المديونية المالية.",
  "Record correction": "تسجيل تصحيح",
  "Record Dispute Resolution": "تسجيل قرار الاعتراض",
  "Record Money Transfer": "تسجيل تحويل مالي",
  "Record Partner Payment": "تسجيل دفعة من الشريك",
  "Record Partner Payout": "تسجيل مبلغ مصروف للشريك",
  "Record Resolution": "تسجيل القرار",
  "Record the agreed resolution note so the partner can review and accept the statement.": "سجّل توضيح القرار المتفق عليه حتى يراجعه الشريك ويقبل كشف الحساب.",
  "Record Transfer": "تسجيل تحويل",
  "Record Type": "نوع السجل",
  "Recorded FP Collections (once per booking)": "تحصيلات فورث بيراميدا المسجلة، مرة واحدة لكل حجز",
  "Recorded guest collections": "تحصيلات الضيوف المسجلة",
  "Recorded Guest Collections": "تحصيلات الضيوف المسجلة",
  "Recorded Partner Collections (once per booking)": "تحصيلات الشريك المسجلة، مرة واحدة لكل حجز",
  "Reduces existing Finance debt after Admin verifies the payment. This does not fund Wallet.": "يخفض المديونية المالية بعد تحقق الإدارة من الدفع. لا يضيف رصيدًا إلى المحفظة.",
  "Ref:": "المرجع:",
  "Reference": "المرجع",
  "Refresh Platform Pulse": "تحديث النظرة المالية العامة",
  "Register a formal discrepancy against a verified operational or settlement record.": "سجّل اعتراضًا على سجل تشغيلي أو مالي محدد تم التحقق منه.",
  "Register Dispute": "تسجيل اعتراض",
  "Reject dispute claim": "رفض المطالبة",
  "rejected claims": "مطالبات مرفوضة",
  "Reload Finance to obtain this agency’s current balance.": "أعد تحميل الحسابات للحصول على الرصيد الحالي لهذه الوكالة.",
  "Remove receipt": "إزالة الإيصال",
  "Reopen case": "إعادة فتح الحالة",
  "Reopen with a clear reason; an existing active case for the same target must be handled first": "أعد الفتح بسبب واضح؛ يجب معالجة أي حالة نشطة أخرى تخص نفس السجل أولًا",
  "Request escalation": "طلب تصعيد",
  "Request partner evidence": "طلب دليل من الشريك",
  "Required Workflow Action": "الإجراء المطلوب",
  "Resolution note recorded. Partner can now review again.": "سُجل توضيح القرار. يمكن للشريك المراجعة مجددًا.",
  "Resolution Rationale Note": "توضيح سبب القرار",
  "Resolved & Closed": "محسوم ومغلق",
  "Resolving a case records a decision. It does not adjust Finance, fund Wallet or send a refund. Link the authorized correction separately.": "حسم الحالة يسجل قرارًا. لا يعدل الحساب المالي أو يمول المحفظة أو يرسل رد مبلغ. اربط التصحيح المصرح به بشكل منفصل.",
  "Returned bank payment credited": "إضافة رصيد عن دفعة بنكية مرتجعة",
  "Reversal Audit Reason": "سبب القيد العكسي",
  "Reversals (": "القيود العكسية (",
  "Reverse": "عكس",
  "Reversed": "معكوس",
  "Review": "مراجعة",
  "Review complete monthly statements with detailed excursion breakdowns, verify passenger counts, inspect guest collections, download CSV/PDF audits, and accept or dispute periods.": "راجع كشوف الحساب الشهرية وتفاصيل الرحلات والمسافرين والتحصيلات، ونزّل CSV أو PDF، ثم اقبل الكشف أو اعترض عليه.",
  "Review original transaction references, audit discussion, uploaded evidence, and make authoritative decisions.": "راجع مراجع العمليات والمناقشات والأدلة المرفوعة وسجّل القرار الإداري.",
  "Review Required": "مطلوب مراجعة",
  "Review status unavailable": "حالة المراجعة غير متاحة",
  "Review the booking details and ledger. Accepting acknowledges this statement; it does not pay the balance. A resolved statement can be accepted; further concerns can be raised as an independent case.": "راجع بيانات الحجز والسجل. القبول يقر بالكشف ولا يسدد رصيده. يمكن قبول كشف حُسم اعتراضه، وفتح حالة مستقلة لأي مخاوف إضافية.",
  "Review your company's currency-specific balances, payment allocations, and ledger transaction movements.": "راجع أرصدة شركتك حسب العملة وتخصيصات المدفوعات والحركات المالية.",
  "Room": "الغرفة",
  "Save assignment": "حفظ المسؤول",
  "Saved operation may already exist. Reload Finance before retrying.": "قد تكون العملية حُفظت بالفعل. أعد تحميل الحسابات قبل إعادة المحاولة.",
  "Search agencies": "البحث عن وكالات",
  "Search agency by brand, legal name, or ID...": "ابحث باسم الوكالة التجاري أو القانوني أو معرّفها...",
  "Search by currency, dates...": "ابحث بالعملة أو التواريخ...",
  "Search by reference, guest or description": "ابحث بالمرجع أو الضيف أو الوصف",
  "Search ledger memo or ID...": "ابحث بملاحظة القيد أو معرّفه...",
  "Search partner by name or ID…": "ابحث باسم الشريك أو معرّفه...",
  "Search subject, ID, partner, user…": "ابحث بالموضوع أو المعرّف أو الشريك أو المستخدم...",
  "Search target records": "البحث عن السجلات المعنية",
  "Search transfers by reference...": "ابحث بمرجع التحويل...",
  "Search travel agencies by brand name, legal entity, or ID…": "ابحث عن وكالة السفر باسمها التجاري أو القانوني أو معرّفها...",
  "Select a correction": "اختر تصحيحًا",
  "Select a Dispute Case": "اختر حالة اعتراض",
  "Select a Partner Agency…": "اختر وكالة شريكة...",
  "Select a Partner to View Finance": "اختر شريكًا لعرض حساباته",
  "Select a receipt for this payment method.": "اختر إيصالًا لطريقة الدفع هذه.",
  "Select a record": "اختر سجلًا",
  "Select a Statement": "اختر كشف حساب",
  "Select a travel agency partner to inspect monthly statements, view excursion breakdowns, and issue settlement invoices.": "اختر وكالة شريكة لعرض كشوفها الشهرية وتفاصيل الرحلات وإصدار كشوف الحساب.",
  "Select an agency": "اختر وكالة",
  "Select settlement currency": "اختر عملة الحساب",
  "Selected linked record": "السجل المرتبط المحدد",
  "Separate payment verification, only if evidence matches another payment": "التحقق من دفعة مستقلة، فقط إذا طابق الدليل دفعة أخرى",
  "Settlement Payment Rails": "وسائل السداد",
  "Settlement Rails & Methods": "وسائل السداد وطرقه",
  "Settlement Statement": "كشف الحساب المالي",
  "Shared": "مشترك",
  "Show Advanced Tools": "إظهار الأدوات المتقدمة",
  "Show All Partners": "إظهار جميع الشركاء",
  "Signed Amount": "المبلغ بإشارته",
  "Signed Movement": "الحركة بإشارتها",
  "Special ledger credit, debit, or administrative adjustment": "قيد إضافة أو خصم أو تعديل إداري",
  "Standard ledger posting": "قيد مالي عادي",
  "Start investigation": "بدء التحقيق",
  "Statement": "كشف الحساب",
  "Statement accepted and permanently closed.": "قُبل كشف الحساب وأُغلقت مراجعته.",
  "Statement Detail Navigation": "التنقل في تفاصيل كشف الحساب",
  "Statement issued to Partner for formal review.": "أُصدر كشف الحساب لمراجعة الشريك.",
  "Statement Line Item": "بند في كشف الحساب",
  "Statement Period:": "فترة كشف الحساب:",
  "Statement prepared from immutable ledger movements. Review it before issuing to partner.": "أُعد الكشف من القيود المالية المحفوظة. راجعه قبل إصداره للشريك.",
  "Statement review disputes and independent cases are separate. Acceptance does not settle money or close independent cases.": "اعتراض مراجعة كشف الحساب والحالات المستقلة مساران منفصلان. القبول لا يسدد الأموال ولا يغلق الحالات المستقلة.",
  "Statement Status": "حالة كشف الحساب",
  "Statement voided with audit reason. The accounting period can now be re-prepared.": "أُلغي الكشف مع توضيح السبب. يمكن إعداد كشف جديد للفترة.",
  "Statements": "كشوف الحساب",
  "Submit agency response": "إرسال رد الوكالة",
  "Submit discrepancy claims against bookings or settlement statements, upload encrypted evidence documents, and track formal case adjudication.": "قدّم اعتراضًا على حجز أو كشف حساب، وأرفق أدلة محفوظة بشكل خاص، وتابع التحقيق والقرار.",
  "Suspended": "موقوف",
  "Switch Agency": "تبديل الوكالة",
  "Switch Partner": "تبديل الشريك",
  "Target record": "السجل المعني",
  "Target Record Reference": "مرجع السجل المعني",
  "Target records could not be loaded.": "تعذر تحميل السجلات المعنية.",
  "The end date is exclusive. For example, for September, set From to": "تاريخ النهاية غير شامل. مثلًا، لشهر سبتمبر، اضبط البداية على",
  "The partner agency will receive this statement and can inspect and accept the closing balance.": "ستتلقى الوكالة كشف الحساب لتراجعه وتقر برصيده الختامي.",
  "The partner has disputed this statement. Add a resolution explanation to allow the partner to review again.": "اعترض الشريك على الكشف. أضف توضيح القرار لتمكينه من المراجعة مجددًا.",
  "This statement is prepared as a draft. Review the excursion breakdown below and issue it for partner review, or void it to make corrections.": "هذا الكشف مسودة. راجع تفاصيله وأصدره لمراجعة الشريك، أو ألغِه لإعداد كشف مصحح.",
  "This will create a balancing reversal entry on the immutable ledger.": "سينشئ هذا قيدًا معاكسًا في السجل المالي المحفوظ.",
  "This will create a negative balancing entry to nullify the manual adjustment.": "سينشئ هذا قيدًا معاكسًا لإلغاء أثر التعديل اليدوي.",
  "To settle Finance debt, contact Admin to record your verified payment against Finance. A Wallet top-up alone does not settle this balance.": "لسداد المديونية المالية، تواصل مع الإدارة لتسجيل دفعتك المتحقق منها على الحساب المالي. تمويل المحفظة وحده لا يسدد هذا الرصيد.",
  "To UTC (Exclusive)": "إلى UTC، غير شامل",
  "Total bank amount received before allocation": "إجمالي المبلغ المستلم في البنك قبل التخصيص",
  "Total Statements": "إجمالي كشوف الحساب",
  "Tour Cost": "رسوم الرحلة",
  "Tours": "الرحلات",
  "Tours & Excursions": "الجولات والرحلات",
  "Transaction Reference:": "مرجع العملية:",
  "Transfer correction posted as a ledger reversal entry.": "سُجل تصحيح التحويل كقيد عكسي.",
  "Transfer Movement": "اتجاه التحويل",
  "Transfer Receipt Proof": "إيصال إثبات التحويل",
  "Trigger Reason:": "سبب المراجعة:",
  "Try clearing search or filters.": "جرّب مسح البحث أو التصفية.",
  "Type": "النوع",
  "Unable to load dispute details.": "تعذر تحميل تفاصيل الاعتراض.",
  "Unable to load disputes.": "تعذر تحميل الاعتراضات.",
  "Unable to load finance history.": "تعذر تحميل التاريخ المالي.",
  "Unable to load finance settings.": "تعذر تحميل الإعدادات المالية.",
  "Unable to load financial reviews.": "تعذر تحميل المراجعات المالية.",
  "Unable to load Partner finance.": "تعذر تحميل حسابات الشريك.",
  "Unable to load statement details.": "تعذر تحميل تفاصيل كشف الحساب.",
  "Unable to load statements.": "تعذر تحميل كشوف الحساب.",
  "Unable to open dispute.": "تعذر فتح الاعتراض.",
  "Unable to post adjustment.": "تعذر تسجيل التعديل.",
  "Unable to prepare statement.": "تعذر إعداد كشف الحساب.",
  "Unable to record transfer.": "تعذر تسجيل التحويل.",
  "Unable to refresh statements.": "تعذر تحديث كشوف الحساب.",
  "Unable to reload disputes.": "تعذر إعادة تحميل الاعتراضات.",
  "Unable to reverse adjustment.": "تعذر عكس التعديل.",
  "Unable to reverse transfer.": "تعذر عكس التحويل.",
  "Unable to update dispute status.": "تعذر تحديث حالة الاعتراض.",
  "Unable to update statement.": "تعذر تحديث كشف الحساب.",
  "Unable to upload attachment.": "تعذر رفع المرفق.",
  "Unassigned": "غير مسند",
  "Unconverted Collection Records": "سجلات تحصيل لم تُحول عملتها",
  "Under Investigation": "قيد التحقيق",
  "Under Review": "قيد المراجعة",
  "Unresolved commercial cases": "حالات تجارية غير محسومة",
  "Unsettled tour collections awaiting payment under credit agreement terms.": "مبالغ الرحلات غير المسددة وفق شروط الائتمان المتفق عليها.",
  "Upload Evidence": "رفع دليل",
  "Upload Supporting Documentation": "رفع مستندات داعمة",
  "Upload supporting receipts, bank proofs, or booking vouchers.": "أرفق إيصالات أو إثباتات بنكية أو قسائم حجوزات داعمة.",
  "USD": "دولار أمريكي",
  "User": "المستخدم",
  "UTC exclusive accounting period • Prepared": "فترة محاسبية بنهاية غير شاملة بتوقيت UTC • أُعدت",
  "Verified available Finance credit": "الرصيد المالي المتحقق منه والمتاح",
  "Verified bank payment": "دفعة بنكية تم التحقق منها",
  "Verified Finance payment reducing agency debt; excludes Wallet top-ups": "دفعة مالية متحقق منها تخفض مديونية الوكالة؛ لا تشمل تمويل المحفظة",
  "View Partner": "عرض الشريك",
  "View Statements": "عرض كشوف الحساب",
  "Void Statement": "إلغاء كشف الحساب",
  "Voided": "ملغى",
  "Voiding this prepared statement unlocks the accounting period so it can be re-prepared.": "إلغاء هذه المسودة يتيح إعداد كشف آخر للفترة.",
  "Waiting": "بانتظار",
  "Waiting for Admin review": "بانتظار مراجعة الإدارة",
  "Waiting for Partner response": "بانتظار رد الشريك",
  "Waiting on Evidence": "بانتظار الأدلة",
  "Waiting on Partner": "بانتظار الشريك",
  "Wallet booking payment corrected": "تم تصحيح سداد الحجز من المحفظة",
  "Wallet deficits are shown separately in Collections": "تُعرض مديونيات المحفظة بشكل منفصل في التحصيلات",
  "Wallet deposit request": "طلب إيداع للمحفظة",
  "Wallet funding does not settle existing Finance debt. Contact Admin to record a verified Finance payment.": "تمويل المحفظة لا يسدد المديونية المالية القائمة. تواصل مع الإدارة لتسجيل دفعة مالية متحقق منها.",
  "Wallet recovery debt": "مديونية استرداد المحفظة",
  "Wallet recovery payment": "سداد مديونية استرداد المحفظة",
  "Wallet transaction": "حركة المحفظة",
  "Wallet withdrawal": "سحب من المحفظة",
  "Wallet withdrawal request and payout lifecycle": "طلب سحب من المحفظة ومراحل صرفه",
  "Withdrawal also requires Wallet eligibility and an approved destination.": "يتطلب السحب أيضًا استيفاء شروط المحفظة ووجود وجهة معتمدة.",
  "your agency": "وكالتك",
  "Your agency": "وكالتك",
  "Zero net Finance balance": "صافي الرصيد المالي صفر",
  "Zero net Finance balance does not certify that every booking or payment has been audited.": "صافي الرصيد المالي صفر لا يعني أن كل حجز أو دفعة خضعا للتدقيق.",
  "Zero net outstanding obligation": "صافي المستحق صفر",
  "Collections awaiting conversion are excluded": "تُستبعد التحصيلات التي تنتظر تحويل العملة",
  "No pending review remains for this booking, or it is unavailable to your role.": "لا توجد مراجعة معلقة لهذا الحجز، أو أنها غير متاحة لصلاحياتك.",
  "{hours} hours": "{hours} ساعة",
  "Current agency Finance net balance": "صافي الرصيد المالي الحالي للوكالة",
  "Related active cases": "الحالات النشطة المرتبطة",
  "Search verified payments by reference": "البحث عن الدفعات المتحقق منها بالمرجع",
  "Showing first {count} cases": "تُعرض أول {count} حالات",
  "Statement acceptance, payment and cases are tracked separately.": "تُتابع حالة قبول الكشف والمدفوعات والحالات بشكل منفصل.",
  "This current agency balance includes activity outside this statement period.": "يشمل رصيد الوكالة الحالي حركات خارج فترة هذا الكشف.",
  "Waiting since": "بانتظار الإجراء منذ",
  "This operation belongs to another case action.": "هذه العملية تخص إجراءً آخر على الحالة.",
  "Select bank evidence for this agency and currency.": "اختر دليل دفع لهذه الوكالة والعملة.",
  "Case assigned": "تم إسناد الحالة",
  "Escalation requested": "طُلب التصعيد",
  "Case reopened": "أُعيد فتح الحالة",
  "Financial correction linked": "رُبط التصحيح المالي",
  "New dispute opened": "فُتح اعتراض جديد",
  "Partner evidence requested": "طُلب دليل من الشريك",
  "Dispute resolved": "حُسم الاعتراض",
  "Dispute rejected": "رُفض الاعتراض",
  "Partner response received": "وصل رد الشريك",
  "Dispute under review": "الاعتراض قيد المراجعة",
  "Dispute reopened": "أُعيد فتح الاعتراض",
  "Dispute assigned": "أُسند الاعتراض",
  "Dispute escalation requested": "طُلب تصعيد الاعتراض",
  "Dispute correction linked": "رُبط تصحيح الاعتراض",
  "Dispute update": "تحديث الاعتراض",
  "Provide a clear note of 10 to 1000 characters.": "اكتب توضيحًا واضحًا من 10 إلى 1000 حرف.",
  "Only an admin can reconcile a statement.": "مطابقة كشف الحساب متاحة للإدارة فقط.",
  "Only issued statements can be reconciled.": "لا يمكن مطابقة كشف لم يُصدر بعد.",
  "This statement already reconciles.": "هذا الكشف متطابق بالفعل.",
  "Choose a completed UTC period of no more than 366 days.": "اختر فترة مكتملة بتوقيت UTC لا تزيد على 366 يومًا.",
  "The Partner must be active.": "يجب أن يكون الشريك نشطًا.",
  "Choose a configured settlement currency.": "اختر عملة حساب مهيأة.",
  "This period overlaps an existing statement in this currency.": "تتداخل هذه الفترة مع كشف موجود بنفس العملة.",
  "This period has too many movements; choose a shorter period.": "تحتوي الفترة على حركات كثيرة؛ اختر فترة أقصر.",
  "The statement changed concurrently; retry.": "تغير كشف الحساب أثناء العملية؛ أعد المحاولة.",
  "This action is not available to your role.": "هذا الإجراء غير متاح لصلاحياتك.",
  "The statement is no longer in the expected review state.": "لم يعد الكشف في حالة المراجعة المتوقعة.",
  "The statement changed; reload it.": "تغير كشف الحساب؛ أعد تحميله.",
  "Use a positive amount with at most two decimals.": "أدخل مبلغًا موجبًا بمنزلتين عشريتين كحد أقصى.",
  "The transfer amount must be positive.": "يجب أن يكون مبلغ التحويل موجبًا.",
  "Check the currency and transfer date.": "تحقق من العملة وتاريخ التحويل.",
  "This operation ID was already used with different transfer details.": "استُخدم معرّف العملية هذا مع بيانات تحويل مختلفة.",
  "The transfer currency is unknown.": "عملة التحويل غير معروفة.",
  "Choose a method enabled for this transfer type.": "اختر طريقة دفع مفعلة لهذا النوع من التحويلات.",
  "This method requires a reference.": "تتطلب طريقة الدفع مرجعًا.",
  "This payment method requires a receipt.": "تتطلب طريقة الدفع إيصالًا.",
  "The booking must have a confirmed snapshot in the transfer currency.": "يجب أن تكون للحجز بيانات تجارية مؤكدة بعملة التحويل.",
  "The payment exceeds the amount this Partner owes in this currency and allocation.": "تتجاوز الدفعة المبلغ المستحق على الشريك في هذه العملة ونطاق التخصيص.",
  "The payout exceeds the credit owed to this Partner in this currency and allocation.": "يتجاوز الصرف الرصيد المستحق للشريك في هذه العملة ونطاق التخصيص.",
  "The receipt is unavailable, expired, or already used. Select the file again.": "الإيصال غير متاح أو انتهت صلاحيته أو استُخدم بالفعل. اختر الملف مجددًا.",
  "The receipt was already used.": "استُخدم الإيصال بالفعل.",
  "Give a clear reversal reason.": "اكتب سببًا واضحًا للقيد العكسي.",
  "The original ledger entry is missing.": "القيد المالي الأصلي غير موجود.",
  "This transfer has already been reversed.": "عُكس هذا التحويل بالفعل.",
  "Enter a positive adjustment with at most two decimals.": "أدخل مبلغ تعديل موجبًا بمنزلتين عشريتين كحد أقصى.",
  "The adjustment amount is out of range.": "مبلغ التعديل خارج النطاق المسموح.",
  "A currency and clear reason are required.": "يجب تحديد العملة وسبب واضح.",
  "The booking must belong to this Partner and have a confirmed snapshot in this currency.": "يجب أن يخص الحجز هذا الشريك وتكون له بيانات تجارية مؤكدة بهذه العملة.",
  "A reversal requires a reason.": "يتطلب القيد العكسي سببًا.",
  "Only manual adjustments can be reversed through this action.": "يمكن عكس التعديلات اليدوية فقط من خلال هذا الإجراء.",
  "This ledger entry has already been reversed.": "عُكس هذا القيد المالي بالفعل.",
  "Provide a valid attachment file name.": "استخدم اسم ملف صالحًا للمرفق.",
  "Enter a subject and a clear reason of 10 to 2000 characters.": "أدخل موضوعًا وسببًا واضحًا من 10 إلى 2000 حرف.",
  "An active dispute already exists for this record.": "توجد حالة اعتراض نشطة لهذا السجل بالفعل.",
  "Explain the response or decision in 10 to 2000 characters.": "اشرح الرد أو القرار من 10 إلى 2000 حرف.",
  "This action is not available in the current dispute state.": "هذا الإجراء غير متاح في الحالة الحالية للاعتراض.",
  "Choose an authorized correction for this agency. Existing correction links cannot be replaced.": "اختر تصحيحًا مصرحًا به لهذه الوكالة. لا يمكن استبدال روابط التصحيح الموجودة.",
  "The dispute changed; reload before responding.": "تغير الاعتراض؛ أعد تحميله قبل الرد.",
  "Partner attachments must be shared.": "يجب أن تكون مرفقات الشريك مشتركة.",
  "Upload a PDF, JPEG, PNG, or WebP attachment up to 5 MB.": "ارفع مرفق PDF أو JPEG أو PNG أو WebP بحجم لا يزيد على 5 ميجابايت.",
  "Attachments can be added only while the dispute is open.": "يمكن إضافة المرفقات فقط أثناء فتح الاعتراض.",
  "Use a positive bank receipt amount with at most two decimals.": "أدخل مبلغ إيصال بنكي موجبًا بمنزلتين عشريتين كحد أقصى.",
  "The receipt belongs to another agency.": "الإيصال يخص وكالة أخرى.",
  "The allocated bank amount must be positive.": "يجب أن يكون مبلغ التخصيص موجبًا.",
  "This operation already has a different bank payment allocation.": "ترتبط هذه العملية بالفعل بتخصيص مختلف لدفعة بنكية.",
  "Upload a PDF, JPEG, PNG, or WebP receipt up to 5 MB.": "ارفع إيصال PDF أو JPEG أو PNG أو WebP بحجم لا يزيد على 5 ميجابايت.",
  "Partners may upload receipts only for their own collections.": "يمكن للشركاء رفع إيصالات تحصيلاتهم الخاصة فقط.",
  "Explain the response or decision in 10 to 1800 characters.": "اشرح الرد أو القرار من 10 إلى 1800 حرفًا.",
  "Unavailable net credit (including reserved amounts)": "صافي الرصيد غير المتاح، ويشمل المبالغ المحجوزة",
  "Resolve outstanding same-currency Finance allocations.": "سوِّ الالتزامات المالية القائمة بنفس العملة.",
  "Open disputes restrict Finance credit.": "تقيد الاعتراضات المفتوحة استخدام الرصيد المالي.",
  "Some bookings have pending financial reviews.": "توجد حجوزات لها مراجعات مالية معلقة.",
  "Some Finance credit is reserved.": "بعض الرصيد المالي محجوز.",
  "Outgoing funds are restricted by account review.": "الصرف مقيد بسبب مراجعة الحساب.",
  "Review verification and posting status for this credit.": "راجع التحقق من هذا الرصيد وحالة تسجيله المالي.",
  "Platform Receivables": "مستحقات المنصة",
  "Debtor Accounts": "حسابات مدينة",
  "All Accounts Settled": "جميع الحسابات مسواة",
  "Settlement Position": "موقف التسوية",
  "Settled ($0.00)": "مسوى (0.00$)",
  "Clean Financial Standing": "موقف مالي سليم",
  "Loading partner accounts...": "جاري تحميل حسابات الشركاء...",
  "Debt Collections": "تحصيل الديون",
  "Table view": "عرض الجدول",
  "Grid view": "عرض الشبكة",
  "Reconciled through tour settlements": "تسوى عبر تسويات الرحلات",
  "agencies with unsettled balances": "وكالات لديها أرصدة غير مسواة",
  "B2B Travel Partner Accounts": "حسابات شركاء السفر B2B",
  "Payable credits": "أرصدة دائنة مستحقة",
  "Date & Time": "التاريخ والوقت",
  "Event / Type": "الحدث / النوع",
  "Tour & Service Details": "تفاصيل الجولة والخدمة",
  "Financial Impact": "الأثر المالي",
  "Inspect Booking": "فحص الحجز",
  "activities": "أنشطة",
  "Audit": "تدقيق",
  "Added to partner debt (Reversed collection)": "أُضيفت إلى مديونية الشريك (عكس تحصيل)",
  "Added to partner balance": "أُضيفت إلى رصيد الشريك",
  "Collection Reversal": "عكس تحصيل",
  "Confirm Collection Correction": "تأكيد تصحيح التحصيل",
  "Approve Correction": "الموافقة على التصحيح",
  "Fourth Piramida requested to correct this collection amount. Confirm to update your settlement balance.": "طلبت شركة فورث بيراميدا تصحيح مبلغ هذا التحصيل. قم بالتأكيد لتحديث رصيد التسوية الخاص بك.",
  "Correction Pending Partner Confirmation": "التصحيح بانتظار تأكيد الشريك",
  "Correction request sent to partner. Posts to ledger once approved.": "تم إرسال طلب التصحيح إلى الشريك. سيتم التسجيل في دفتر الأستاذ بمجرد الموافقة.",
  "A correction confirmation request will be sent to the partner. Once approved, the adjustment will post to the ledger.": "سيتم إرسال طلب تأكيد التصحيح إلى الشريك. بمجرد الموافقة، سيتم ترحيل التعديل إلى دفتر الأستاذ.",
  "Check this box to apply the correction immediately without sending a confirmation request to the partner.": "حدد هذا المربع لتطبيق التصحيح فوراً دون إرسال طلب تأكيد إلى الشريك.",
  "Correction confirmation request sent to partner.": "تم إرسال طلب تأكيد التصحيح إلى الشريك.",
  "Collection Reconciliation": "تسوية تحصيل",
  "Dispute Reversal": "الاعتراض على عكس التحصيل",
  "Transferred to Wallet balance": "محوّل إلى رصيد المحفظة",
  "Paid out via bank transfer": "مسحوب عبر تحويل بنكي",
  "Paid from Wallet balance": "مدفوع من رصيد المحفظة",
  "Total Credit Balance": "إجمالي الرصيد الدائن",
  "Ready for Payout": "جاهز للسحب",
  "Pending Clearance": "قيد المقاصة والتحقق",
  "Due on Completion": "مستحق عند الإتمام",
  "Amount Due": "المبلغ المستحق",
  "Payment Terms": "شروط السداد",
  "Total Commercial Credit": "إجمالي الرصيد التجاري الدائن",
  "Reconciled Balance": "الرصيد المسوى",
  "Payable today under agreed terms": "مستحق السداد اليوم بموجب الشروط المتفق عليها",
  "All current dues settled": "تمت تسوية جميع المستحقات الحالية",
  "Action required · Exceeded grace terms": "يتطلب إجراءً · تم تجاوز فترة السماح",
  "Good standing · No late debt": "حساب سليم · لا توجد متأخرات",
  "Due in 7 Days": "مستحق خلال 7 أيام",
  "Matures this week · Prepare wire": "يستحق هذا الأسبوع · جهز التحويل البنكي",
  "No upcoming dues this week": "لا توجد مستحقات خلال هذا الأسبوع",
  "Unbilled Tours": "رحلات قيد الفوترة",
  "Accruing until next monthly statement": "قيد التراكم حتى موعد كشف الحساب القادم",
  "All completed tours invoiced": "تمت فوترة جميع الرحلات المكتملة",
  "Payment Proofs": "إثباتات الدفع",
  "Financial Overview": "الملخص المالي",
  "Review Proofs": "مراجعة الإثباتات",
  "You have {count} partner payment proof(s) awaiting review.": "لديك {count} إثبات(ات) دفع بانتظار المراجعة والاعتماد.",
  "No payment proofs submitted yet. Use 'Submit Payment Proof' above to upload your bank transfer slip.": "لم يتم إرسال أي إثباتات دفع بعد. استخدم زر 'إرسال إثبات الدفع' أعلاه لإرفاق إيصال التحويل البنكي.",
  "Dispute ID & Date": "رقم وتاريخ النزاع",
  "Subject & Target": "الموضوع والسجل المرتبط",
  "Opened By": "مقدم الطلب"
};

/** Multilingual Phase 2 Finance copy for Arabic, Polish, and German. */
export const financeMultilingualCopy: Readonly<Record<string, readonly [string, string, string]>> = {
  ", found": [
    "، وُجد",
    ", znaleziono",
    ", gefunden"
  ],
  ": expected": [
    ": المتوقع",
    ": oczekiwano",
    ": erwartet"
  ],
  "...and {count} more errors": [
    "...و {count} أخطاء إضافية",
    "...i jeszcze {count} błędów",
    "...und {count} weitere Fehler"
  ],
  "{count} maintenance scripts excluded": [
    "تم استبعاد {count} من برامج الصيانة",
    "Wykluczono {count} skryptów konserwacyjnych",
    "{count} Wartungsskripte ausgeschlossen"
  ],
  "{count} need review": [
    "{count} بحاجة للمراجعة",
    "{count} wymaga przeglądu",
    "{count} erfordern Überprüfung"
  ],
  "{remaining} messages pending": [
    "{remaining} رسالة معلقة",
    "{remaining} oczekujących komunikatów",
    "{remaining} Nachrichten ausstehend"
  ],
  "{valid} valid translations ({newCount} new, {changed} updated). All placeholders verified.": [
    "{valid} ترجمة صحيحة ({newCount} جديدة، {changed} محدثة). تم التحقق من جميع العناصر النائبة.",
    "{valid} prawidłowych tłumaczeń ({newCount} nowych, {changed} zaktualizowanych). Wszystkie zmienne zweryfikowane.",
    "{valid} gültige Übersetzungen ({newCount} neu, {changed} aktualisiert). Alle Platzhalter verifiziert."
  ],
  "⚠️ Note: Full catalog and large missing exports contain thousands of strings and exceed single AI chat output limits. Use the batch workflow above for AI translation.": [
    "⚠️ ملاحظة: يحتوي الكتالوج الكامل وملفات التصدير الكبيرة على آلاف النصوص وتتجاوز حدود استجابة محادثة الذكاء الاصطناعي الواحدة. استخدم آلية الدفعات أعلاه للترجمة بالذكاء الاصطناعي.",
    "⚠️ Uwaga: Pełny katalog i duże pliki eksportu zawierają tysiące ciągów i przekraczają limit pojedynczej odpowiedzi AI. Użyj powyższego przepływu wsadowego do tłumaczenia AI.",
    "⚠️ Hinweis: Der vollständige Katalog und große Exporte enthalten Tausende von Texten und überschreiten das Ausgabelimit eines einzelnen KI-Chats. Nutzen Sie für die KI-Übersetzung den obigen Stapel-Workflow."
  ],
  "100 strings": [
    "100 نص",
    "100 ciągów",
    "100 Texte"
  ],
  "200 strings (Rec.)": [
    "200 نص (موصى به)",
    "200 ciągów (Zalecane)",
    "200 Texte (Empfohlen)"
  ],
  "250 strings": [
    "250 نص",
    "250 ciągów",
    "250 Texte"
  ],
  "50 strings": [
    "50 نص",
    "50 ciągów",
    "50 Texte"
  ],
  "500 strings": [
    "500 نص",
    "500 ciągów",
    "500 Texte"
  ],
  "Accepts UI batch or package JSON": [
    "يقبل دفعات الواجهة أو ملف حزمة JSON",
    "Akceptuje pliki wsadowe interfejsu lub pakiety JSON",
    "Akzeptiert UI-Batch oder Paket-JSON"
  ],
  "Account Standing": [
    "حالة الحساب",
    "Stan konta",
    "Kontostatus"
  ],
  "Admin overrides": [
    "تجاوزات المسؤول",
    "Nadpisania administratora",
    "Administrator-Überschreibungen"
  ],
  "AI Batch Translation Studio": [
    "استوديو الترجمة بالدفعات بالذكاء الاصطناعي",
    "Studio wsadowego tłumaczenia AI",
    "KI-Batch-Übersetzungsstudio"
  ],
  "All completed tours and payments are fully settled.": [
    "جميع الرحلات المكتملة والمدفوعات مسواة بالكامل.",
    "Wszystkie zrealizowane wycieczki i płatności są w pełni rozliczone.",
    "Alle durchgeführten Touren und Zahlungen sind vollständig ausgeglichen."
  ],
  "All strings translated!": [
    "تمت ترجمة جميع النصوص!",
    "Wszystkie ciągi przetłumaczone!",
    "Alle Texte übersetzt!"
  ],
  "Batch size": [
    "حجم الدفعة",
    "Rozmiar partii",
    "Batch-Größe"
  ],
  "Batch Size:": [
    "حجم الدفعة:",
    "Rozmiar partii:",
    "Batch-Größe:"
  ],
  "batches of {size}": [
    "دفعات من {size}",
    "partie po {size}",
    "Batches von {size}"
  ],
  "CLI maintenance strings from apps/api/src/scripts/ are excluded from interface requirements": [
    "تم استبعاد نصوص الصيانة من apps/api/src/scripts/ من متطلبات الواجهة",
    "Ciągi konserwacyjne CLI z apps/api/src/scripts/ są wykluczone z wymagań interfejsu",
    "CLI-Wartungstexte aus apps/api/src/scripts/ sind von den Benutzeroberflächen-Anforderungen ausgenommen"
  ],
  "Commercial credit owed to partner on the platform.": [
    "ائتمان تجاري مستحق للشريك على المنصة.",
    "Kredyt handlowy należny partnerowi na platformie.",
    "Dem Partner auf der Plattform geschuldetes Geschäftsguthaben."
  ],
  "Communications activity recorded": [
    "تم تسجيل نشاط الاتصالات",
    "Zarejestrowano aktywność komunikacyjną",
    "Kommunikationsaktivität erfasst"
  ],
  "Copy instructions with placeholder safety rules and paste into ChatGPT or Claude with the JSON.": [
    "انسخ التعليمات مع قواعد أمان العناصر النائبة والصقها في ChatGPT أو Claude مع ملف JSON.",
    "Skopiuj instrukcje wraz z zasadami bezpieczeństwa zmiennych i wklej do ChatGPT lub Claude razem z plikiem JSON.",
    "Kopieren Sie die Anweisungen mit den Platzhalter-Sicherheitsregeln und fügen Sie sie zusammen mit der JSON-Datei in ChatGPT oder Claude ein."
  ],
  "CREDIT": [
    "رصيد دائن",
    "KREDYT",
    "GUTHABEN"
  ],
  "Credit balance calculated from verified bookings and settlements.": [
    "رصيد دائن محسوب من الحجوزات والتسويات المؤكدة.",
    "Saldo dodatnie obliczone na podstawie zweryfikowanych rezerwacji i rozliczeń.",
    "Guthabensaldo berechnet aus verifizierten Buchungen und Abrechnungen."
  ],
  "Custom Saved": [
    "مخصص محفوظ",
    "Zapisane niestandardowe",
    "Benutzerdefiniert gespeichert"
  ],
  "Defaults": [
    "القيم الافتراضية",
    "Domyślne",
    "Standardwerte"
  ],
  "Dispute activity recorded": [
    "تم تسجيل نشاط النزاع",
    "Zarejestrowano aktywność sporu",
    "Konfliktaktivität erfasst"
  ],
  "Download Batch JSON": [
    "تنزيل دفعة JSON",
    "Pobierz partię JSON",
    "Batch-JSON herunterladen"
  ],
  "Download Next {count}": [
    "تنزيل الـ {count} التالية",
    "Pobierz następne {count}",
    "Nächste {count} herunterladen"
  ],
  "Download the next chunk of missing messages. Sized to fit AI response limits.": [
    "تنزيل المجموعة التالية من الرسائل المفقودة. بحجم ملائم لحدود استجابة الذكاء الاصطناعي.",
    "Pobierz kolejną partię brakujących komunikatów. Rozmiar dopasowany do limitów odpowiedzi AI.",
    "Laden Sie den nächsten Stapel fehlender Texte herunter. Dimensioniert für die Antwortgrenzen der KI."
  ],
  "Ending Balance": [
    "الرصيد الختامي",
    "Saldo końcowe",
    "Endsaldo"
  ],
  "Enforces {placeholders} preservation and pure JSON output": [
    "يفرض الحفاظ على {placeholders} وإخراج JSON نقي فقط",
    "Wymusza zachowanie {placeholders} i czysty format wyjściowy JSON",
    "Erzwingt die Beibehaltung von {placeholders} und reine JSON-Ausgabe"
  ],
  "File selected: {count} messages": [
    "الملف المحدد: {count} رسالة",
    "Wybrano plik: {count} komunikatów",
    "Datei ausgewählt: {count} Texte"
  ],
  "Full Catalog & Archive Exports (Offline backups & developer use)": [
    "تصدير الكتالوج والأرشيف بالكامل (نسخ احتياطية غير متصلة واستخدام المطورين)",
    "Pełny katalog i eksport archiwum (kopie offline i do użytku programistów)",
    "Vollständiger Katalog & Archivexporte (Offline-Backups & Entwicklernutzung)"
  ],
  "Importing batch {current} of {total}...": [
    "جارٍ استيراد الدفعة {current} من {total}...",
    "Importowanie partii {current} z {total}...",
    "Importiere Batch {current} von {total}..."
  ],
  "Localization activity recorded": [
    "تم تسجيل نشاط الترجمة",
    "Zarejestrowano aktywność lokalizacji",
    "Lokalisierungsaktivität erfasst"
  ],
  "LOCKED": [
    "محجوز",
    "ZABLOKOWANE",
    "GESPERRT"
  ],
  "Needs Translation": [
    "بحاجة للترجمة",
    "Wymaga tłumaczenia",
    "Übersetzung erforderlich"
  ],
  "Net unpaid receivables across all partner agencies": [
    "صافي المستحقات غير المدفوعة عبر جميع وكالات الشركاء",
    "Należności netto od wszystkich agencji partnerskich",
    "Netto-Forderungen aller Partneragenturen"
  ],
  "No Change": [
    "لا تغيير",
    "Bez zmian",
    "Keine Änderung"
  ],
  "Overdue Amount": [
    "المبلغ المتأخر",
    "Zaległa kwota",
    "Überfälliger Betrag"
  ],
  "Partner activity recorded": [
    "تم تسجيل نشاط الشريك",
    "Zarejestrowano aktywność partnera",
    "Partneraktivität erfasst"
  ],
  "Placeholder Mismatch Detected ({count} errors)": [
    "تم اكتشاف عدم تطابق في العناصر النائبة ({count} أخطاء)",
    "Wykryto niezgodność zmiennych ({count} błędów)",
    "Platzhalter-Diskrepanz festgestellt ({count} Fehler)"
  ],
  "Platform activity recorded": [
    "تم تسجيل نشاط المنصة",
    "Zarejestrowano aktywność platformy",
    "Plattformaktivität erfasst"
  ],
  "Platform Default": [
    "الافتراضي للمنصة",
    "Domyślne dla platformy",
    "Plattformstandard"
  ],
  "Please correct placeholder errors before importing.": [
    "يرجى تصحيح أخطاء العناصر النائبة قبل الاستيراد.",
    "Proszę poprawić błędy zmiennych przed importem.",
    "Bitte korrigieren Sie Platzhalterfehler vor dem Import."
  ],
  "Please fix these placeholder keys in your JSON and re-upload before importing.": [
    "يرجى تصحيح مفاتيح العناصر النائبة في ملف JSON وإعادة الرفع قبل الاستيراد.",
    "Proszę poprawić klucze zmiennych w pliku JSON i przesłać go ponownie przed importem.",
    "Bitte korrigieren Sie diese Platzhalterschlüssel in Ihrer JSON-Datei und laden Sie sie vor dem Import erneut hoch."
  ],
  "Pre-flight validation passed! 0 errors.": [
    "اجتاز التحقق الأولي بنجاح! 0 أخطاء.",
    "Wstępna walidacja zakończona sukcesem! 0 błędów.",
    "Vorabprüfung bestanden! 0 Fehler."
  ],
  "Ready Coverage": [
    "تغطية جاهزة",
    "Gotowe pokrycie",
    "Bereite Abdeckung"
  ],
  "Reviews Pending": [
    "مراجعات معلقة",
    "Oczekujące weryfikacje",
    "Prüfungen ausstehend"
  ],
  "Saved": [
    "تم الحفظ",
    "Zapisano",
    "Gespeichert"
  ],
  "Security activity recorded": [
    "تم تسجيل نشاط الأمان",
    "Zarejestrowano aktywność bezpieczeństwa",
    "Sicherheitsaktivität erfasst"
  ],
  "SPENDING PAUSED": [
    "الإنفاق موقوف مؤقتًا",
    "WYDATKI WSTRZYMANE",
    "AUSGABEN PAUSIERT"
  ],
  "Standard platform terms": [
    "الشروط القياسية للمنصة",
    "Standardowe warunki platformy",
    "Standard-Plattformbedingungen"
  ],
  "Statement activity recorded": [
    "تم تسجيل نشاط كشف الحساب",
    "Zarejestrowano aktywność rozliczenia",
    "Abrechnungsaktivität erfasst"
  ],
  "Step 1: Export": [
    "الخطوة 1: التصدير",
    "Krok 1: Eksport",
    "Schritt 1: Exportieren"
  ],
  "Step 2: Translate": [
    "الخطوة 2: الترجمة",
    "Krok 2: Tłumaczenie",
    "Schritt 2: Übersetzen"
  ],
  "Step 3: Import": [
    "الخطوة 3: الاستيراد",
    "Krok 3: Import",
    "Schritt 3: Importieren"
  ],
  "System Built-In": [
    "مدمج بالنظام",
    "Wbudowane w system",
    "Systemintegriert"
  ],
  "The AI translated or modified placeholders inside curly brackets. Placeholders like {count} or {name} must remain identical to English.": [
    "قام الذكاء الاصطناعي بترجمة أو تعديل العناصر النائبة بين الأقواس المعقوفة. يجب أن تظل عناصر مثل {count} أو {name} مطابقة للإنجليزية تمامًا.",
    "Sztuczna inteligencja przetłumaczyła lub zmodyfikowała zmienne w nawiasach klamrowych. Zmienne takie jak {count} lub {name} muszą pozostać identyczne jak w języku angielskim.",
    "Die KI hat Platzhalter in geschweiften Klammern übersetzt oder geändert. Platzhalter wie {count} oder {name} müssen mit dem Englischen identisch bleiben."
  ],
  "Tour configuration updated": [
    "تم تحديث إعدادات الرحلة",
    "Zaktualizowano konfigurację wycieczki",
    "Tourkonfiguration aktualisiert"
  ],
  "Tours needing translation: {count}": [
    "رحلات بحاجة للترجمة: {count}",
    "Wycieczki wymagające tłumaczenia: {count}",
    "Touren, die übersetzt werden müssen: {count}"
  ],
  "Translate interface messages in manageable chunks using ChatGPT, Claude, or Gemini. Preserves tokens and prevents truncation.": [
    "ترجمة رسائل الواجهة في أجزاء يمكن إدارتها باستخدام ChatGPT أو Claude أو Gemini. يحافظ على الرموز ويمنع الاقتطاع.",
    "Tłumacz komunikaty interfejsu w łatwych do zarządzania fragmentach za pomocą ChatGPT, Claude lub Gemini. Oszczędza tokeny i zapobiega obcinaniu.",
    "Übersetzen Sie Schnittstellennachrichten in überschaubaren Blöcken mit ChatGPT, Claude oder Gemini. Spart Token und verhindert Abschneiden."
  ],
  "Translate with AI": [
    "الترجمة بالذكاء الاصطناعي",
    "Przetłumacz za pomocą AI",
    "Mit KI übersetzen"
  ],
  "Upload & Validate": [
    "الرفع والتحقق",
    "Prześlij i zweryfikuj",
    "Hochladen & Validieren"
  ],
  "Upload the translated JSON. Placeholders and syntax are pre-validated before import.": [
    "ارفع ملف JSON المترجم. يتم التحقق مسبقًا من العناصر النائبة وبنية الملف قبل الاستيراد.",
    "Prześlij przetłumaczony plik JSON. Zmienne i składnia są wstępnie sprawdzane przed importem.",
    "Laden Sie die übersetzte JSON-Datei hoch. Platzhalter und Syntax werden vor dem Import vorab validiert."
  ],
  "Using English fallback": [
    "استخدام الإنجليزية كبديل",
    "Używanie angielskiego tekstu zastępczego",
    "Verwendung des englischen Fallbacks"
  ],
  "Zero Balance": [
    "رصيد صفر",
    "Zerowe saldo",
    "Nullsaldo"
  ],

  "Load older activity": ["تحميل العمليات الأقدم", "Wczytaj starsze operacje", "Ältere Vorgänge laden"],
  "The activity history could not be loaded.": ["تعذر تحميل سجل العمليات.", "Nie udało się wczytać historii operacji.", "Der Aktivitätsverlauf konnte nicht geladen werden."],
  "No matching activity in loaded records.": ["لا توجد عمليات مطابقة في السجلات المحمّلة.", "Brak pasujących operacji we wczytanych zapisach.", "Keine passenden Vorgänge in den geladenen Einträgen."],
  "loaded activities": ["عملية محمّلة", "wczytanych operacji", "geladenen Vorgängen"],
  "USD total unavailable": ["الإجمالي بالدولار غير متاح", "Suma w USD niedostępna", "USD-Gesamtsumme nicht verfügbar"],
  "Settlement unavailable": ["التسوية غير متاحة", "Rozliczenie niedostępne", "Abrechnung nicht verfügbar"],
  "(partial FX)": ["(تحويل جزئي)", "(częściowe przeliczenie)", "(teilweise umgerechnet)"],
  "Missing rates for: {currencies}": ["أسعار الصرف غير متاحة لـ: {currencies}", "Brak kursów dla: {currencies}", "Fehlende Wechselkurse für: {currencies}"],
  "Awaiting month-end close ({months})": ["بانتظار إغلاق الشهر ({months})", "Oczekiwanie na zamknięcie miesiąca ({months})", "Monatsabschluss ausstehend ({months})"],
  "No overdue · All prior cycles settled": ["لا مبالغ متأخرة · تمت تسوية جميع الفترات السابقة", "Brak zaległości · Wszystkie poprzednie okresy rozliczone", "Keine Rückstände · Alle früheren Zeiträume abgerechnet"],
  "Select up to {limit} agencies per export.": ["اختر ما يصل إلى {limit} وكالة لكل عملية تصدير.", "Wybierz maksymalnie {limit} agencji na jeden eksport.", "Wählen Sie bis zu {limit} Agenturen pro Export aus."],
  "The export exceeds 5,000 agencies. Narrow your filters or export selected agencies.": ["يتجاوز التصدير ٥٠٠٠ وكالة. ضيّق نطاق التصفية أو صدّر الوكالات المحددة.", "Eksport obejmuje ponad 5000 agencji. Zawęź filtry lub wyeksportuj wybrane agencje.", "Der Export umfasst mehr als 5.000 Agenturen. Grenzen Sie die Filter ein oder exportieren Sie ausgewählte Agenturen."],
  "Confirm Collection Correction": [
    "تأكيد تصحيح التحصيل",
    "Potwierdź korektę pobrania",
    "Bestätigen Sie die Korrektur der Einziehung"
  ],
  "Approve Correction": [
    "الموافقة على التصحيح",
    "Zatwierdź korektę",
    "Korrektur genehmigen"
  ],
  "Fourth Piramida requested to correct this collection amount. Confirm to update your settlement balance.": [
    "طلبت شركة فورث بيراميدا تصحيح مبلغ هذا التحصيل. قم بالتأكيد لتحديث رصيد التسوية الخاص بك.",
    "Firma Fourth Piramida poprosiła o skorygowanie kwoty tego pobrania. Potwierdź, aby zaktualizować saldo rozliczeń.",
    "Fourth Piramida hat um Korrektur dieses Einziehungsbetrags gebeten. Bestätigen Sie, um Ihren Abrechnungssaldo zu aktualisieren."
  ],
  "Correction Pending Partner Confirmation": [
    "التصحيح بانتظار تأكيد الشريك",
    "Korekta oczekuje na potwierdzenie partnera",
    "Korrektur wartet auf Partnerbestätigung"
  ],
  "Correction request sent to partner. Posts to ledger once approved.": [
    "تم إرسال طلب التصحيح إلى الشريك. سيتم التسجيل في دفتر الأستاذ بمجرد الموافقة.",
    "Prośba o korektę wysłana do partnera. Zostanie zaksięgowana po zatwierdzeniu.",
    "Korrekturanfrage an Partner gesendet. Wird nach Genehmigung im Hauptbuch verbucht."
  ],
  "A correction confirmation request will be sent to the partner. Once approved, the adjustment will post to the ledger.": [
    "سيتم إرسال طلب تأكيد التصحيح إلى الشريك. بمجرد الموافقة، سيتم ترحيل التعديل إلى دفتر الأستاذ.",
    "Prośba o potwierdzenie korekty zostanie wysłana do partnera. Po zatwierdzeniu korekta zostanie zaksięgowana w księdze głównej.",
    "Eine Bestätigungsanfrage zur Korrektur wird an den Partner gesendet. Nach der Genehmigung wird die Anpassung im Hauptbuch verbucht."
  ],
  "Check this box to apply the correction immediately without sending a confirmation request to the partner.": [
    "حدد هذا المربع لتطبيق التصحيح فوراً دون إرسال طلب تأكيد إلى الشريك.",
    "Zaznacz to pole, aby natychmiast zastosować korektę bez wysyłania prośby o potwierdzenie do partnera.",
    "Aktivieren Sie dieses Kontrollkästchen, um die Korrektur sofort anzuwenden, ohne eine Bestätigungsanfrage an den Partner zu senden."
  ],
  "Correction confirmation request sent to partner.": [
    "تم إرسال طلب تأكيد التصحيح إلى الشريك.",
    "Prośba o potwierdzenie korekty została wysłana do partnera.",
    "Bestätigungsanfrage zur Korrektur wurde an den Partner gesendet."
  ],
  "Statement Awaiting Your Review": [
    "كشف الحساب بانتظار مراجعتك",
    "Zestawienie oczekuje na Twoją weryfikację",
    "Abrechnung wartet auf Ihre Prüfung"
  ],
  "Review the totals and excursion bookings below to accept or dispute.": [
    "راجع الإجماليات وحجوزات الرحلات أدناه للقبول أو تقديم اعتراض.",
    "Sprawdź poniższe podsumowanie i rezerwacje wycieczek, aby zaakceptować lub zgłosić spór.",
    "Prüfen Sie die Gesamtsummen und Ausflugsbuchungen unten, um die Abrechnung anzunehmen oder zu beanstanden."
  ],
  "Draft Statement Ready for Issue": [
    "مسودة كشف الحساب جاهزة للإصدار",
    "Projekt zestawienia gotowy do wystawienia",
    "Abrechnungsentwurf bereit zur Ausgabe"
  ],
  "Issue this statement for partner review or void it to make corrections.": [
    "أصدر كشف الحساب لمراجعة الشريك أو قم بإلغائه لإجراء تصحيحات.",
    "Wystaw to zestawienie do weryfikacji przez partnera lub unieważnij je, aby wprowadzić poprawki.",
    "Geben Sie diese Abrechnung zur Partnerprüfung frei oder stornieren Sie sie für Korrekturen."
  ],
  "Statement Disputed by Partner": [
    "كشف الحساب معترض عليه من الشريك",
    "Zestawienie zakwestionowane przez partnera",
    "Abrechnung vom Partner beanstandet"
  ],
  "Record a dispute resolution note to allow the partner to review again.": [
    "سجل ملاحظة حل النزاع لإتاحة مراجعة كشف الحساب للشريك مجدداً.",
    "Zapisz notatkę z rozstrzygnięcia sporu, aby umożliwić partnerowi ponowną weryfikację.",
    "Erfassen Sie eine Erklärung zur Streitbeilegung, damit der Partner die Abrechnung erneut prüfen kann."
  ],
  "Finished reviewing bookings?": [
    "هل انتهيت من مراجعة الحجوزات؟",
    "Zakończono przeglądanie rezerwacji?",
    "Überprüfung der Buchungen abgeschlossen?"
  ],
  "Accept to finalize the statement or dispute if any line item needs adjustment.": [
    "اقبل لاعتماد كشف الحساب نهائياً أو اعترض إذا كان أي بند يتطلب تعديلاً.",
    "Zaakceptuj, aby sfinalizować rozliczenie, lub zgłoś spór, jeśli wymagana jest korekta jakiejkolwiek pozycji.",
    "Akzeptieren Sie die Abrechnung oder beanstanden Sie sie, wenn eine Position korrigiert werden muss."
  ],
  "Money You Owe": ["أموال مستحقة عليك", "Kwota do zapłaty", "Offener Rechnungsbetrag"],
  "Partner Owes Us": ["مستحق على الشريك", "Partner jest nam winien", "Partner schuldet uns"],
  "Credit in Your Favor": ["رصيد في صالحك", "Kredyt na Twoją korzyść", "Guthaben zu Ihren Gunsten"],
  "We Owe Partner": ["مستحق للشريك", "Jesteśmy winni partnerowi", "Wir schulden dem Partner"],
  "Balance: 0.00": ["الرصيد: 0.00", "Saldo: 0.00", "Saldo: 0,00"],
  "Payment Overdue": ["دفعة متأخرة", "Płatność przeterminowana", "Zahlung überfällig"],
  "Payment Due Today": ["دفعة مستحقة اليوم", "Płatność wymagalna dzisiaj", "Zahlung heute fällig"],
  "Open Balance": ["رصيد مفتوح", "Otwarte saldo", "Offener Saldo"],
  "Partner Overdue": ["الشريك متأخر في السداد", "Partner zalega z płatnością", "Partner überfällig"],
  "Due Today": ["مستحق اليوم", "Wymagalne dzisiaj", "Heute fällig"],
  "Payment is overdue by {days} days past the agreed deadline.": [
    "الدفعة متأخرة بمقدار {days} يوماً عن الموعد النهائي المتفق عليه.",
    "Płatność jest spóźniona o {days} dni po uzgodnionym terminie.",
    "Zahlung ist seit {days} Tagen über dem vereinbarten Zahlungsziel fällig."
  ],
  "Payment is due today. Please arrange a bank transfer.": [
    "الدفعة مستحقة اليوم. يرجى ترتيب تحويل بنكي.",
    "Płatność jest wymagalna dzisiaj. Prosimy o wykonanie przelewu.",
    "Zahlung ist heute fällig. Bitte Banküberweisung veranlassen."
  ],
  "Unpaid balance for completed tours awaiting bank transfer.": [
    "رصيد غير مسدد للرحلات المكتملة بانتظار التحويل البنكي.",
    "Nieopłacone saldo za zakończone wycieczki oczekujące na przelew.",
    "Offener Betrag für durchgeführte Touren, Banküberweisung ausstehend."
  ],
  "Partner is overdue by {days} days past agreed deadline.": [
    "الشريك متأخر بمقدار {days} يوماً عن الموعد النهائي المحدد.",
    "Partner zalega o {days} dni po uzgodnionym terminie.",
    "Partner ist um {days} Tage über dem vereinbarten Zahlungsziel überfällig."
  ],
  "Payment is due today from partner.": [
    "الدفعة مستحقة اليوم من الشريك.",
    "Płatność od partnera jest wymagalna dzisiaj.",
    "Zahlung des Partners ist heute fällig."
  ],
  "Open balance for completed tours awaiting bank transfer.": [
    "رصيد مفتوح للرحلات المكتملة بانتظار التحويل البنكي.",
    "Otwarte saldo za zrealizowane wycieczki oczekujące na przelew.",
    "Offener Saldo für abgeschlossene Touren, Banküberweisung ausstehend."
  ],
  "Overdue by {days} days past payment deadline.": [
    "متأخر بمقدار {days} يوماً عن موعد السداد النهائي.",
    "Zaległość: {days} dni po terminie płatności.",
    "Überfällig um {days} Tage nach Zahlungsziel."
  ],
  "Overdue by {days} days past deadline.": [
    "متأخر بمقدار {days} يوماً عن الموعد النهائي.",
    "Zaległość: {days} dni po terminie.",
    "Überfällig um {days} Tage nach Frist."
  ],
  "Payment is due today ({dueNow}).": [
    "الدفعة مستحقة اليوم ({dueNow}).",
    "Płatność przypada dzisiaj ({dueNow}).",
    "Zahlung ist heute fällig ({dueNow})."
  ],
  "Payment due today ({dueNow}).": [
    "دفعة مستحقة اليوم ({dueNow}).",
    "Płatność wymagalna dzisiaj ({dueNow}).",
    "Zahlung heute fällig ({dueNow})."
  ],
  "Balance for completed tours. Please pay by your agreed invoice date.": [
    "رصيد الرحلات المكتملة. يرجى السداد بحلول تاريخ الفاتورة المتفق عليه.",
    "Saldo za zrealizowane wycieczki. Prosimy o płatność do uzgodnionego terminu faktury.",
    "Saldo für durchgeführte Touren. Bitte bis zum vereinbarten Rechnungsdatum zahlen."
  ],
  "Open balance within agreed payment terms.": [
    "رصيد مفتوح ضمن شروط السداد المتفق عليها.",
    "Otwarte saldo w ramach uzgodnionych warunków płatności.",
    "Offener Saldo im Rahmen der vereinbarten Zahlungsbedingungen."
  ],
  "*Payments are recorded after bank verification by platform staff.": [
    "*يتم تسجيل المدفوعات بعد التحقق البنكي من قبل فريق المنصة.",
    "*Płatności są księgowane po weryfikacji bankowej przez zespół platformy.",
    "*Zahlungen werden nach Bankprüfung durch Plattform-Mitarbeiter erfasst."
  ],
  "*Settled when verified bank payment is recorded.": [
    "*تتم التسوية فور تسجيل دفعة بنكية موثقة.",
    "*Rozliczenie następuje po zaksięgowaniu zweryfikowanej wpłaty bankowej.",
    "*Ausgeglichen, sobald die verifizierte Banküberweisung erfasst ist."
  ],
  "Agreed timeframe to pay after tours are completed.": [
    "الإطار الزمني المتفق عليه للسداد بعد اكتمال الرحلات.",
    "Uzgodniony termin płatności po zakończeniu wycieczek.",
    "Vereinbarte Zahlungsfrist nach Durchführung der Touren."
  ],
  "Agreed schedule for partner to settle completed tours.": [
    "الجدول الزمني المتفق عليه لقيام الشريك بتسوية الرحلات المكتملة.",
    "Uzgodniony harmonogram rozliczeń zrealizowanych wycieczek przez partnera.",
    "Vereinbarter Abrechnungsplan für durchgeführte Touren des Partners."
  ],
  "Pay via bank wire transfer and upload receipt for verification.": [
    "ادفع عبر تحويل بنكي وقم برفع الإيصال للتحقق.",
    "Opłać przelewem bankowym i prześlij potwierdzenie do weryfikacji.",
    "Per Banküberweisung zahlen und Beleg zur Prüfung hochladen."
  ],
  "Recorded via bank wire transfer and payment proof receipt.": [
    "يُسجل عبر تحويل بنكي وإيصال إثبات السداد.",
    "Rejestrowane na podstawie przelewu bankowego i dowodu wpłaty.",
    "Erfassung per Banküberweisung und Zahlungsnachweis."
  ],
  "Credit balance on your account. Can be applied to future tours or paid out once cleared.*": [
    "رصيد دائن في حسابك. يمكن استخدامه للرحلات القادمة أو سحبه بعد المقاصة.*",
    "Saldo kredytowe na koncie. Może być użyte na przyszłe wycieczki lub wypłacone po rozliczeniu.*",
    "Guthaben auf Ihrem Konto. Kann für zukünftige Touren genutzt oder nach Freigabe ausgezahlt werden.*"
  ],
  "*Subject to account verification, clearance periods, and bank transfer limits.": [
    "*يخضع للتحقق من الحساب وفترات المقاصة وحدود التحويل البنكي.",
    "*Z zastrzeżeniem weryfikacji konta, okresów rozliczeniowych i limitów przelewów.",
    "*Vorbehaltlich Kontoverifizierung, Freigabefristen und Überweisungslimits."
  ],
  "Credit balance on partner's account.": [
    "رصيد دائن في حساب الشريك.",
    "Saldo kredytowe na koncie partnera.",
    "Guthabensaldo auf dem Partnerkonto."
  ],
  "*Eligible credit can be paid out or transferred to partner wallet.": [
    "*الرصيد المؤهل يمكن صرفه أو تحويله إلى محفظة الشريك.",
    "*Uprawniony kredyt może zostać wypłacony lub przeniesiony do portfela partnera.",
    "*Berechtigtes Guthaben kann ausgezahlt oder ins Partner-Wallet übertragen werden."
  ],
  "Available Credit": [
    "الرصيد المتاح",
    "Dostępny kredyt",
    "Verfügbares Guthaben"
  ],
  "Available credit ready to withdraw to bank or move to Wallet.": [
    "رصيد متاح وجاهز للسحب إلى البنك أو التحويل إلى المحفظة.",
    "Dostępne środki gotowe do wypłaty na konto lub do portfela.",
    "Verfügbares Guthaben, bereit zur Auszahlung oder zum Übertrag ins Wallet."
  ],
  "Cleared credit eligible for bank payout or Wallet transfer.": [
    "رصيد تم تبرئته مؤهل للصرف البنكي أو التحويل للمحفظة.",
    "Rozliczone środki uprawnione do wypłaty bankowej lub przelewu do portfela.",
    "Freigegebenes Guthaben, berechtigt für Bankauszahlung oder Wallet-Übertrag."
  ],
  "Credit temporarily held during routine tour review or open dispute.": [
    "رصيد محتجز مؤقتاً أثناء مراجعة روتينية للرحلة أو اعتراض مفتوح.",
    "Środki tymczasowo wstrzymane podczas rutynowej weryfikacji wycieczki lub sporu.",
    "Guthaben vorübergehend während Tour-Überprüfung oder Reklamation einbehalten."
  ],
  "Balance is zero, but {count} tour review(s) are still in progress.": [
    "الرصيد صفر، ولكن توجد {count} رحلة قيد المراجعة حالياً.",
    "Saldo wynosi zero, ale trwa jeszcze weryfikacja {count} wycieczek.",
    "Saldo ist null, aber {count} Tour-Überprüfung(en) laufen noch."
  ],
  "No open balance.": [
    "لا يوجد رصيد مفتوح.",
    "Brak otwartego salda.",
    "Kein offener Saldo."
  ],
  "No open tour charges or overdue balance.": [
    "لا توجد رسوم رحلات مفتوحة أو رصيد متأخر.",
    "Brak otwartych opłat za wycieczki ani zaległych sald.",
    "Keine offenen Tourgebühren oder überfälligen Beträge."
  ],
  "Total Unpaid Tour Balances": [
    "إجمالي أرصدة الرحلات غير المسددة",
    "Całkowite nieopłacone salda wycieczek",
    "Gesamte offene Tour-Salden"
  ],
  "Total tour charges awaiting settlement across all partner agencies.": [
    "إجمالي مستحقات الرحلات بانتظار التسوية عبر جميع الوكالات الشريكة.",
    "Łączne opłaty za wycieczki oczekujące na rozliczenie ze wszystkimi partnerami.",
    "Gesamte Tourgebühren aller Partneragenturen vor Abrechnung."
  ],
  "Agencies with Open Balances": [
    "وكالات لديها أرصدة مفتوحة",
    "Agencje z otwartymi saldami",
    "Agenturen mit offenen Salden"
  ],
  "{count} agencies currently have open tour balances.": [
    "{count} وكالة لديها حالياً أرصدة رحلات مفتوحة.",
    "{count} agencji ma obecnie otwarte salda wycieczek.",
    "{count} Agenturen haben derzeit offene Tour-Salden."
  ],
  "Total Credits Owed to Partners": [
    "إجمالي الأرصدة الدائنة المستحقة للشركاء",
    "Łączne kredyty należne partnerom",
    "Gesamte Guthaben zugunsten der Partner"
  ],
  "Credit balances owed to partners across the platform.": [
    "الأرصدة الدائنة المستحقة للشركاء عبر كامل المنصة.",
    "Salda kredytowe należne partnerom na całej platformie.",
    "Guthabensalden aller Partner auf der Plattform."
  ],
  "Total Overdue:": [
    "إجمالي المتأخرات:",
    "Łącznie przeterminowane:",
    "Gesamt überfällig:"
  ],
  "Total tour balances past their agreed payment deadline.": [
    "إجمالي أرصدة الرحلات التي تجاوزت الموعد النهائي المحدد للسداد.",
    "Łączne salda wycieczek po uzgodnionym terminie płatności.",
    "Gesamte Tour-Salden nach Ablauf des Zahlungsziels."
  ],
  "Oldest Overdue Tour:": [
    "أقدم رحلة متأخرة السداد:",
    "Najstarsza zaległa wycieczka:",
    "Älteste überfällige Tour:"
  ],
  "Earliest unpaid completed tour awaiting settlement.": [
    "أقدم رحلة مكتملة غير مسددة بانتظار التسوية.",
    "Najwcześniejsza zrealizowana, nieopłacona wycieczka.",
    "Früheste durchgeführte unbezahlte Tour vor Abrechnung."
  ],
  "Overdue Agencies": [
    "وكالات متأخرة السداد",
    "Zalegające agencje",
    "Überfällige Agenturen"
  ],
  "Balance Owed": [
    "الرصيد المستحق",
    "Należne saldo",
    "Offener Betrag"
  ],
  "No Overdue Balances": [
    "لا توجد أرصدة متأخرة",
    "Brak przeterminowanych sald",
    "Keine überfälligen Salden"
  ],
  "All partner agencies are currently within their agreed payment terms.": [
    "جميع الوكالات الشريكة حالياً ضمن شروط السداد المتفق عليها.",
    "Wszystkie agencje partnerskie mieszczą się w uzgodnionych warunkach płatności.",
    "Alle Partneragenturen liegen derzeit innerhalb der Zahlungsfristen."
  ],
  "WITHIN TERMS": ["ضمن الشروط", "W TERMINIE", "IN FRIST"],
  "DUE TODAY": ["مستحق اليوم", "WYMAGALNE DZIŚ", "HEUTE FÄLLIG"],
  "OVERDUE": ["متأخر", "PRZETERMINOWANE", "ÜBERFÄLLIG"],
  "CLEARED": ["خالص", "ROZLICZONE", "FREIGEGEBEN"],
  "HELD": ["معلق", "WSTRZYMANE", "EINBEHALTEN"],
  "REVIEWS PENDING": ["مراجعات معلقة", "OCZEKUJE NA WERYFIKACJĘ", "ÜBERPRÜFUNGEN OFFEN"],
  "Clean": ["سليم", "Czyste", "Einwandfrei"],
  "Eligible for Payout": ["مؤهل للسحب", "Uprawnione do wypłaty", "Auszahlungsberechtigt"],
  "Currency Balances": ["أرصدة العملات", "Salda walutowe", "Währungssalden"],
  "Balances are kept separate for each currency.": [
    "يتم الاحتفاظ بالأرصدة منفصلة لكل عملة على حدة.",
    "Salda są prowadzone oddzielnie dla każdej waluty.",
    "Salden werden für jede Währung getrennt geführt."
  ],
  "Overdue by {days} days": [
    "متأخر بمقدار {days} يوماً",
    "Przeterminowane o {days} dni",
    "Überfällig um {days} Tage"
  ],
  "Payment due": [
    "دفعة مستحقة",
    "Wymagalna płatność",
    "Zahlung fällig"
  ],
  "Commercial Billing Terms & Payment Due Dates": [
    "شروط الفوترة التجارية ومواعيد الاستحقاق",
    "Warunki fakturowania i terminy płatności",
    "Kommerzielle Abrechnungsbedingungen & Fälligkeitstermine"
  ],
  "Past agreed payment deadline": [
    "تجاوز الموعد النهائي المتفق عليه للسداد",
    "Po uzgodnionym terminie płatności",
    "Über dem vereinbarten Zahlungsziel"
  ],
  "No overdue balance": [
    "لا توجد مديونية متأخرة",
    "Brak przeterminowanego salda",
    "Kein überfälliger Saldo"
  ],
  "Payment due today or already past deadline": [
    "الدفعة مستحقة اليوم أو تجاوزت موعدها",
    "Płatność przypada dzisiaj lub minął termin",
    "Zahlung heute fällig oder bereits überfällig"
  ],
  "No payments due today": [
    "لا توجد دفعات مستحقة اليوم",
    "Brak płatności przypadających na dziś",
    "Keine Zahlungen heute fällig"
  ],
  "Due within next 7 days": [
    "مستحق خلال الأيام الـ 7 القادمة",
    "Wymagalne w ciągu najbliższych 7 dni",
    "Fällig innerhalb der nächsten 7 Tage"
  ],
  "No payments due this week": [
    "لا توجد دفعات مستحقة هذا الأسبوع",
    "Brak płatności w tym tygodniu",
    "Keine Zahlungen fällig diese Woche"
  ],
  "Tours completed, waiting for next statement": [
    "رحلات مكتملة، بانتظار كشف الحساب القادم",
    "Zakończone wycieczki, oczekujące na kolejne rozliczenie",
    "Touren durchgeführt, warten auf nächsten Auszug"
  ],
  "All completed tours billed": [
    "تمت فوترة جميع الرحلات المكتملة",
    "Wszystkie zakończone wycieczki zafakturowane",
    "Alle durchgeführten Touren abgerechnet"
  ],
  "PARTIALLY OVERDUE": ["متأخر جزئياً", "CZĘŚCIOWO PRZETERMINOWANE", "TEILWEISE ÜBERFÄLLIG"],
  "Partially Overdue": ["متأخر جزئياً", "Częściowo przeterminowane", "Teilweise überfällig"],
  "Total balance is {total}. {overdue} is overdue past deadline, and {withinTerms} is within agreed payment terms.": [
    "إجمالي الرصيد هو {total}. المبلغ المتأخر عن الموعد هو {overdue}، والمبلغ المتبقي {withinTerms} ضمن شروط السداد المتفق عليها.",
    "Całkowite saldo wynosi {total}. {overdue} jest po terminie płatności, a {withinTerms} mieści się w uzgodnionych warunkach płatności.",
    "Der Gesamtsaldo beträgt {total}. {overdue} ist überfällig, und {withinTerms} liegt innerhalb der Zahlungsfristen."
  ],
  "Partner balance is {total}. {overdue} is overdue past deadline, and {withinTerms} is within agreed payment terms.": [
    "رصيد الشريك هو {total}. المبلغ المتأخر عن الموعد هو {overdue}، والمبلغ المتبقي {withinTerms} ضمن شروط السداد المتفق عليها.",
    "Saldo partnera wynosi {total}. {overdue} jest po terminie płatności, a {withinTerms} mieści się w uzgodnionych warunkach płatności.",
    "Der Partnersaldo beträgt {total}. {overdue} ist überfällig, und {withinTerms} liegt innerhalb der Zahlungsfristen."
  ],
  "{overdue} is overdue past deadline. The remaining {withinTerms} is within agreed payment terms.": [
    "{overdue} متأخر عن موعد السداد. المبلغ المتبقي {withinTerms} يقع ضمن شروط السداد المتفق عليها.",
    "{overdue} jest po terminie płatności. Pozostałe {withinTerms} mieści się w uzgodnionych warunkach płatności.",
    "{overdue} ist überfällig. Die verbleibenden {withinTerms} liegen innerhalb der vereinbarten Frist."
  ],
  "Within Agreed Terms": [
    "ضمن الشروط المتفق عليها",
    "W uzgodnionym terminie",
    "Innerhalb der vereinbarten Frist"
  ],
  "Payment scheduled according to agreed payment terms.": [
    "السداد مجدول وفقاً لشروط الدفع المتفق عليها.",
    "Płatność zaplanowana zgodnie z uzgodnionymi warunkami płatności.",
    "Zahlung gemäß den vereinbarten Zahlungsbedingungen fällig."
  ],
  "Scheduled within agreed payment terms.": [
    "مجدول ضمن شروط السداد المتفق عليها.",
    "Zaplanowane w uzgodnionych warunkach płatności.",
    "Fällig im Rahmen der vereinbarten Zahlungsbedingungen."
  ],
  "Past agreed payment deadline. Please settle immediately.": [
    "تجاوز الموعد النهائي المتفق عليه للسداد. يرجى التسوية فوراً.",
    "Po uzgodnionym terminie płatności. Prosimy o natychmiastowe uregulowanie.",
    "Zahlungsziel überschritten. Bitte sofort begleichen."
  ],
  "Past agreed payment deadline.": [
    "تجاوز الموعد النهائي المتفق عليه للسداد.",
    "Po uzgodnionym terminie płatności.",
    "Zahlungsziel überschritten."
  ],
  "Entire balance is past agreed payment deadline.": [
    "كامل الرصيد تجاوز الموعد النهائي المتفق عليه للسداد.",
    "Całe saldo jest po uzgodnionym terminie płatności.",
    "Der gesamte Saldo ist überfällig."
  ],
  "Payment is past the agreed deadline.": [
    "الدفعة تجاوزت الموعد النهائي المتفق عليه.",
    "Płatność przekroczyła uzgodniony termin.",
    "Zahlung hat die vereinbarte Frist überschritten."
  ],
  "Partner is past the agreed deadline.": [
    "الشريك تجاوز الموعد النهائي المتفق عليه.",
    "Partner przekroczył uzgodniony termin.",
    "Partner hat die vereinbarte Frist überschritten."
  ],
  "Total balance across completed tours, cancellations, payments, and adjustments. Please pay by your agreed payment deadline.": [
    "إجمالي الرصيد عبر الرحلات المكتملة والإلغاءات والمدفوعات والتسويات. يرجى السداد بحلول الموعد النهائي المتفق عليه.",
    "Całkowite saldo obejmujące zakończone wycieczki, anulacje, płatności i korekty. Prosimy o wpłatę do ustalonego terminu.",
    "Gesamtsaldo aus durchgeführten Touren, Stornierungen, Zahlungen und Anpassungen. Bitte bis zum vereinbarten Zahlungsziel begleichen."
  ],
  "Total open balance across completed tours, cancellations, payments, and adjustments.": [
    "إجمالي الرصيد القائم عبر الرحلات المكتملة والإلغاءات والمدفوعات والتسويات.",
    "Całkowite otwarte saldo obejmujące zakończone wycieczki, anulacje, płatności i korekty.",
    "Gesamter offener Saldo aus durchgeführten Touren, Stornierungen, Zahlungen und Anpassungen."
  ],
  "Total unpaid balance across completed tours, cancellations, payments, and adjustments.": [
    "إجمالي الأرصدة غير المسددة عبر الرحلات المكتملة والإلغاءات والمدفوعات والتسويات.",
    "Całkowite nieopłacone saldo obejmujące zakończone wycieczki, anulacje, płatności i korekty.",
    "Gesamter unbezahlter Saldo aus durchgeführten Touren, Stornierungen, Zahlungen und Anpassungen."
  ],
  "Total Unpaid Commercial Balances": [
    "إجمالي الأرصدة التجارية غير المسددة",
    "Całkowite nieopłacone salda handlowe",
    "Gesamte unbezahlte Geschäftssalden"
  ],
  "Total unpaid balances across completed tours, cancellations, payments, and adjustments across all partner agencies.": [
    "إجمالي الأرصدة غير المسددة عبر الرحلات المكتملة والإلغاءات والمدفوعات والتسويات لجميع الوكالات الشريكة.",
    "Całkowite nieopłacone salda obejmujące zakończone wycieczki, anulacje, płatności i korekty we wszystkich agencjach partnerskich.",
    "Gesamte unbezahlte Salden aus durchgeführten Touren, Stornierungen, Zahlungen und Anpassungen über alle Partneragenturen."
  ],
  "Agreed schedule for partner to settle account balances.": [
    "الجدول الزمني المتفق عليه للشريك لتسوية أرصدة الحساب.",
    "Uzgodniony harmonogram rozliczania sald konta przez partnera.",
    "Vereinbarter Zeitplan für den Partner zum Ausgleich der Kontosalden."
  ],
  "Settled via bank wire transfer and verified receipt.": [
    "تتم التسوية عبر تحويل بنكي وإيصال موثق.",
    "Rozliczane przelewem bankowym i zweryfikowanym potwierdzeniem.",
    "Abgerechnet per Banküberweisung und verifiziertem Beleg."
  ],
  "Credit Ready to Move": [
    "رصيد جاهز للتحويل",
    "Kredyt gotowy do przeniesienia",
    "Guthaben bereit zur Übertragung"
  ],
  "Cleared credit you can move to Wallet for bookings or bank payout.": [
    "رصيد موثق يمكنك تحويله إلى المحفظة لاستخدامه في الحجوزات أو طلب صرف بنكي.",
    "Rozliczony kredyt, który możesz przenieść do Portfela na rezerwacje lub zlecenie wypłaty bankowej.",
    "Freigegebenes Guthaben, das Sie für Buchungen oder eine Bankauszahlung in die Wallet übertragen können."
  ],
  "Move Credit to Wallet": [
    "تحويل الرصيد إلى المحفظة",
    "Przenieś kredyt do Portfela",
    "Guthaben in Wallet übertragen"
  ],
  "Move cleared commercial credit to your Wallet to spend or request a bank payout.": [
    "قم بتحويل الرصيد التجاري الموثق إلى محفظتك لاستخدامه أو طلب صرف بنكي.",
    "Przenieś rozliczony kredyt handlowy do Portfela, aby go wydać lub zlecić wypłatę na konto bankowe.",
    "Übertragen Sie freigegebenes Geschäftsguthaben in Ihre Wallet, um es auszugeben oder eine Bankauszahlung zu beantragen."
  ],
  "Eligible for Payout or Transfer": [
    "مؤهل للصرف أو التحويل",
    "Uprawnione do wypłaty lub transferu",
    "Berechtigt für Auszahlung oder Überweisung"
  ],
  "Wallet Deficit Collections Desk": [
    "مكتب تحصيل عجوزات المحفظة",
    "Dział ściągania debetów w Portfelu",
    "Inkasso-Pult für Wallet-Fehlbeträge"
  ],
  "Monitor partner agencies with negative Wallet balances linked to operated tours and dispatch balance reminders.": [
    "متابعة الوكالات الشريكة ذات الأرصدة السالبة في المحفظة والمرتبطة برحلات منفذة وإرسال تذكيرات بالرصيد.",
    "Monitoruj agencje partnerskie z ujemnym saldem w Portfelu powiązanym ze zrealizowanymi wycieczkami i wysyłaj przypomnienia o saldzie.",
    "Partneragenturen mit negativen Wallet-Salden aus durchgeführten Touren überwachen und Zahlungserinnerungen versenden."
  ],
  "Total Wallet Deficit:": [
    "إجمالي عجز المحفظة:",
    "Całkowity debet w Portfelu:",
    "Gesamtes Wallet-Defizit:"
  ],
  "Total negative cash balance owed across partner wallets.": [
    "إجمالي الرصيد النقدي السالب المستحق عبر محافظ الشركاء.",
    "Całkowite ujemne saldo gotówkowe należne w portfelach partnerów.",
    "Gesamter negativer Barbestand in den Partner-Wallets."
  ],
  "Agencies in Deficit": [
    "وكالات لديها عجز",
    "Agencje z debetem",
    "Agenturen im Defizit"
  ],
  "Earliest Tour Operated:": [
    "أقدم رحلة تم تنفيذها:",
    "Najwcześniej zrealizowana wycieczka:",
    "Früheste durchgeführte Tour:"
  ],
  "Earliest tour date linked to an unrecovered wallet deficit.": [
    "تاريخ أقدم رحلة مرتبطة بعجز غير مسترد في المحفظة.",
    "Data najwcześniejszej wycieczki powiązanej z nieuregulowanym debetem w Portfelu.",
    "Datum der frühesten Tour, die mit einem nicht ausgeglichenen Wallet-Defizit verknüpft ist."
  ],
  "Deficit Owed": [
    "العجز المستحق",
    "Należny debet",
    "Geschuldetes Defizit"
  ],
  "No Negative Wallet Balances": [
    "لا توجد أرصدة سالبة في المحافظ",
    "Brak ujemnych sald w Portfelu",
    "Keine negativen Wallet-Salden"
  ],
  "All partner agency wallets are currently in good standing with zero or positive funds.": [
    "جميع محافظ الوكالات الشريكة حالياً في وضع سليم مع أرصدة صفرية أو إيجابية.",
    "Wszystkie portfele agencji partnerskich mają obecnie uregulowany status z zerowym lub dodatnim stanem środków.",
    "Alle Wallets der Partneragenturen sind derzeit im Plus oder ausgeglichen."
  ],
  "{days} days since tour": [
    "{days} يوماً منذ الرحلة",
    "{days} dni od wycieczki",
    "{days} Tage seit Tour"
  ],
  "Deficit pending recovery": [
    "عجز بانتظار التحصيل",
    "Debet oczekujący na pokrycie",
    "Defizit wartet auf Ausgleich"
  ],
  "Earliest linked tour: {date}": [
    "أقدم رحلة مرتبطة: {date}",
    "Najwcześniejsza powiązana wycieczka: {date}",
    "Früheste verknüpfte Tour: {date}"
  ],
  "Wallets Below Zero": [
    "محافظ تحت الصفر",
    "Portfele poniżej zera",
    "Wallets unter Null"
  ],
  "Not Overdue": [
    "غير متأخر",
    "Nieprzeterminowane",
    "Nicht überfällig"
  ],
  "NOT OVERDUE": [
    "غير متأخر",
    "NIEPRZETERMINOWANE",
    "NICHT ÜBERFÄLLIG"
  ],
  "Within agreed payment terms. Not overdue.": [
    "ضمن شروط السداد المتفق عليها. غير متأخر.",
    "W uzgodnionych warunkach płatności. Nieprzeterminowane.",
    "Im Rahmen der vereinbarten Zahlungsbedingungen. Nicht überfällig."
  ],
  "Balance is within agreed payment terms (not overdue).": [
    "الرصيد ضمن شروط السداد المتفق عليها (غير متأخر).",
    "Saldo mieści się w uzgodnionych warunkach płatności (nieprzeterminowane).",
    "Saldo liegt im Rahmen der Zahlungsbedingungen (nicht überfällig)."
  ],
  "Partner balance is within agreed payment terms (not overdue).": [
    "رصيد الشريك ضمن شروط السداد المتفق عليها (غير متأخر).",
    "Saldo partnera mieści się w uzgodnionych warunkach płatności (nieprzeterminowane).",
    "Partnersaldo liegt im Rahmen der Zahlungsbedingungen (nicht überfällig)."
  ],
  "Balance at Start": [
    "الرصيد عند البدء",
    "Saldo początkowe",
    "Anfangssaldo"
  ],
  "Balance when the statement period began.": [
    "الرصيد عند بدء فترة كشف الحساب.",
    "Saldo w momencie rozpoczęcia okresu rozliczeniowego.",
    "Saldo zu Beginn des Abrechnungszeitraums."
  ],
  "Balance you owed when this period began.": [
    "الرصيد المستحق عليك عند بدء هذه الفترة.",
    "Saldo należne od Ciebie na początku tego okresu.",
    "Von Ihnen geschuldeter Saldo zu Beginn dieses Zeitraums."
  ],
  "Balance partner owed when this period began.": [
    "الرصيد المستحق على الشريك عند بدء هذه الفترة.",
    "Saldo należne od partnera na początku tego okresu.",
    "Vom Partner geschuldeter Saldo zu Beginn dieses Zeitraums."
  ],
  "Credit balance in your favor when this period began.": [
    "رصيد دائن لصالحك عند بدء هذه الفترة.",
    "Saldo dodatnie na Twoją korzyść na początku tego okresu.",
    "Guthabensaldo zu Ihren Gunsten zu Beginn dieses Zeitraums."
  ],
  "Credit balance owed to partner when this period began.": [
    "رصيد دائن مستحق للشريك عند بدء هذه الفترة.",
    "Saldo dodatnie należne partnerowi na początku tego okresu.",
    "Dem Partner geschuldetes Guthaben zu Beginn dieses Zeitraums."
  ],
  "Account had a zero balance when this period began.": [
    "كان الحساب برصيد صفر عند بدء هذه الفترة.",
    "Konto miało zerowe saldo na początku tego okresu.",
    "Das Konto wies zu Beginn dieses Zeitraums einen Nullsaldo auf."
  ],
  "YOU OWED": [
    "كنت مديناً",
    "ZALEGŁOŚĆ",
    "SIE SCHULDETEN"
  ],
  "PARTNER OWED": [
    "الشريك كان مديناً",
    "PARTNER ZALEGAŁ",
    "PARTNER SCHULDETE"
  ],
  "Changes This Period": [
    "التغييرات خلال هذه الفترة",
    "Zmiany w tym okresie",
    "Veränderungen in diesem Zeitraum"
  ],
  "Total changes from charges, payments, collections and corrections.": [
    "إجمالي التغييرات الناتجة عن الرسوم والمدفوعات والتحصيلات والتصحيحات.",
    "Łączne zmiany z tytułu opłat, płatności, pobrań i korekt.",
    "Gesamtveränderungen aus Gebühren, Zahlungen, Einzügen und Korrekturen."
  ],
  "INCREASE": [
    "زيادة",
    "WZROST",
    "ERHÖHUNG"
  ],
  "REDUCTION": [
    "تخفيض",
    "REDUKCJA",
    "VERMINDERUNG"
  ],
  "NO CHANGE": [
    "بدون تغيير",
    "BEZ ZMIAN",
    "KEINE ÄNDERUNG"
  ],
  "Net changes increased what you owe by {amount}.": [
    "صافي التغييرات زاد المبلغ المستحق عليك بمقدار {amount}.",
    "Zmiany netto zwiększyły Twoje zobowiązanie o {amount}.",
    "Nettoveränderungen haben Ihre Verbindlichkeiten um {amount} erhöht."
  ],
  "Net changes increased partner balance by {amount}.": [
    "صافي التغييرات زاد رصيد الشريك بمقدار {amount}.",
    "Zmiany netto zwiększyły saldo partnera o {amount}.",
    "Nettoveränderungen haben das Partnersaldo um {amount} erhöht."
  ],
  "Net changes reduced what you owe by {amount}.": [
    "صافي التغييرات خفض المبلغ المستحق عليك بمقدار {amount}.",
    "Zmiany netto zmniejszyły Twoje zobowiązanie o {amount}.",
    "Nettoveränderungen haben Ihre Verbindlichkeiten um {amount} verringert."
  ],
  "Net changes reduced partner balance by {amount}.": [
    "صافي التغييرات خفض رصيد الشريك بمقدار {amount}.",
    "Zmiany netto zmniejszyły saldo partnera o {amount}.",
    "Nettoveränderungen haben das Partnersaldo um {amount} verringert."
  ],
  "No net change across this period's movements.": [
    "لا يوجد تغير صافٍ عبر حركات هذه الفترة.",
    "Brak zmian netto w operacjach tego okresu.",
    "Keine Nettoveränderung durch die Bewegungen dieses Zeitraums."
  ],
  "Balance at End": [
    "الرصيد عند الانتهاء",
    "Saldo końcowe",
    "Endsaldo"
  ],
  "Balance when the statement period finished.": [
    "الرصيد عند انتهاء فترة كشف الحساب.",
    "Saldo w momencie zakończenia okresu rozliczeniowego.",
    "Saldo bei Abschluss des Abrechnungszeitraums."
  ],
  "MONEY YOU OWE": [
    "مبلغ مستحق عليك",
    "KWOTA DO ZAPŁATY",
    "OFFENER BETRAG"
  ],
  "PARTNER OWES US": [
    "الشريك مدين لنا",
    "PARTNER JEST ZADŁUŻONY",
    "PARTNER SCHULDET UNS"
  ],
  "CREDIT IN YOUR FAVOR": [
    "رصيد دائن لصالحك",
    "KREDYT NA TWOJĄ KORZYŚĆ",
    "GUTHABEN ZU IHREN GUNSTEN"
  ],
  "WE OWE PARTNER": [
    "مدينون للشريك",
    "JESTEŚMY WINNI PARTNEROWI",
    "WIR SCHULDEN DEM PARTNER"
  ],
  "FULLY SETTLED": [
    "مسوى بالكامل",
    "W PEŁNI ROZLICZONE",
    "VOLLSTÄNDIG AUSGEGLICHEN"
  ],
  "Final statement balance owed for this period.": [
    "الرصيد النهائي لكشف الحساب المستحق عن هذه الفترة.",
    "Ostateczne saldo rozliczenia należne za ten okres.",
    "Endgültiger Abrechnungssaldo für diesen Zeitraum geschuldet."
  ],
  "Final statement balance owed by partner for this period.": [
    "الرصيد النهائي لكشف الحساب المستحق على الشريك عن هذه الفترة.",
    "Ostateczne saldo rozliczenia należne od partnera za ten okres.",
    "Vom Partner geschuldeter endgültiger Abrechnungssaldo für diesen Zeitraum."
  ],
  "Final statement credit in your favor for this period.": [
    "الرصيد الدائن النهائي لكشف الحساب لصالحك عن هذه الفترة.",
    "Ostateczny kredyt z rozliczenia na Twoją korzyść za ten okres.",
    "Endgültiges Abrechnungsguthaben zu Ihren Gunsten für diesen Zeitraum."
  ],
  "Final commercial credit owed to partner for this period.": [
    "الائتمان التجاري النهائي المستحق للشريك عن هذه الفترة.",
    "Ostateczny kredyt handlowy należny partnerowi za ten okres.",
    "Dem Partner geschuldetes endgültiges Geschäftsguthaben für diesen Zeitraum."
  ],
  "All charges, payments, and movements balanced to zero.": [
    "جميع الرسوم والمدفوعات والحركات تعادلت لتصل إلى الصفر.",
    "Wszystkie opłaty, płatności i operacje zbilansowały się do zera.",
    "Alle Gebühren, Zahlungen und Bewegungen auf Null ausgeglichen."
  ],
  "*Reconciled closing balance reflecting verified audit correction.": [
    "*الرصيد الختامي بعد التسوية يعكس تصحيح التدقيق الموثق.",
    "*Uzgodnione saldo końcowe odzwierciedlające zweryfikowaną korektę audytową.",
    "*Abgestimmter Endsaldo unter Berücksichtigung verifizierter Prüfungskorrekturen."
  ],
  "Period Movement Breakdown & Reconciled Equation": [
    "تفاصيل حركات الفترة والمعادلة المحاسبية المسواة",
    "Zestawienie operacji za okres i uzgodnione równanie",
    "Aufschlüsselung der Periodenbewegungen & abgestimmte Gleichung"
  ],
  "Start + Changes = End": [
    "البدء + التغييرات = الانتهاء",
    "Początek + Zmiany = Koniec",
    "Anfang + Änderungen = Ende"
  ],
  "Exact Reconciliation": [
    "مطابقة محاسبية دقيقة",
    "Dokładne uzgodnienie",
    "Exakte Abstimmung"
  ],
  "Tour Charges": [
    "رسوم الرحلات",
    "Opłaty za wycieczki",
    "Tour-Gebühren"
  ],
  "Tour Bookings": [
    "حجوزات الرحلات",
    "Rezerwacje wycieczek",
    "Tourenbuchungen"
  ],
  "{count} tour booking charge(s)": [
    "{count} رسوم حجز رحلة",
    "{count} opłat(y) za rezerwacje wycieczek",
    "{count} Buchungsgebühr(en) für Touren"
  ],
  "{count} booking charge(s)": [
    "{count} رسوم حجز رحلة",
    "{count} opłat(y) za rezerwacje wycieczek",
    "{count} Buchungsgebühr(en) für Touren"
  ],
  "Cancellations": [
    "الإلغاءات",
    "Anulowania",
    "Stornierungen"
  ],
  "Cancellation Fees": [
    "رسوم الإلغاء",
    "Opłaty za anulowanie",
    "Stornierungsgebühren"
  ],
  "{count} cancellation fee(s)": [
    "{count} رسوم إلغاء",
    "{count} opłat(y) za anulowanie",
    "{count} Stornierungsgebühr(en)"
  ],
  "{count} cancellation charge(s)": [
    "{count} رسوم إلغاء",
    "{count} opłat(y) za anulowanie",
    "{count} Stornierungsgebühr(en)"
  ],
  "Guest Collections": [
    "تحصيلات الضيوف",
    "Płatności gości",
    "Gäste-Zahlungen"
  ],
  "Money Collected from Guests": [
    "الأموال المحصلة من الضيوف",
    "Pobrane wpłaty od gości",
    "Von Gästen eingezogene Gelder"
  ],
  "{count} guest payment(s) collected by platform": [
    "{count} مدفوعات ضيوف محصلة عبر المنصة",
    "{count} wpłat(y) od gości pobranych przez platformę",
    "{count} von der Plattform eingezogene Gästezahlung(en)"
  ],
  "{count} cash collection(s) from guests": [
    "{count} تحصيل نقدي من الضيوف",
    "{count} pobrań gotówki od gości",
    "{count} Bareinzahlung(en) von Gästen"
  ],
  "Bank Payments": [
    "المدفوعات البنكية",
    "Płatności bankowe",
    "Bankzahlungen"
  ],
  "Partner Payments": [
    "مدفوعات الشريك",
    "Płatności partnera",
    "Partnerzahlungen"
  ],
  "{count} direct partner bank payment(s)": [
    "{count} تحويلات بنكية مباشرة من الشريك",
    "{count} bezpośrednich płatności bankowych partnera",
    "{count} direkte Bankzahlung(en) des Partners"
  ],
  "{count} direct bank payment(s) received": [
    "{count} دفعات بنكية مباشرة مستلمة",
    "{count} otrzymanych bezpośrednich płatności bankowych",
    "{count} direkte Bankzahlung(en) erhalten"
  ],
  "Wallet Transfers": [
    "تحويلات المحفظة",
    "Transfery z portfela",
    "Wallet-Überweisungen"
  ],
  "Finance-to-Wallet Transfers": [
    "تحويلات من المالية إلى المحفظة",
    "Przelewy z Finansów do Portfela",
    "Übertragungen von Finanzen zu Wallet"
  ],
  "{count} transfer(s) between Finance and Wallet": [
    "{count} تحويلات بين المالية والمحفظة",
    "{count} transfer(y/ów) między Finansami a Portfelem",
    "{count} Übertragung(en) zwischen Finanzen und Wallet"
  ],
  "{count} transfer(s) between Wallet and Statement": [
    "{count} تحويلات بين المحفظة وكشف الحساب",
    "{count} transfer(y/ów) między Portfelem a Wyciągiem",
    "{count} Übertragung(en) zwischen Wallet und Abrechnung"
  ],
  "Adjustments": [
    "التسويات",
    "Korekty",
    "Anpassungen"
  ],
  "{count} manual accounting adjustment(s)": [
    "{count} تسويات محاسبية يدوية",
    "{count} ręcznych korekt księgowych",
    "{count} manuelle buchhalterische Anpassung(en)"
  ],
  "Reversals": [
    "العمليات المعكوسة",
    "Storna",
    "Stornierungen"
  ],
  "{count} reversed transaction(s)": [
    "{count} عمليات معكوسة",
    "{count} wycofanych transakcji",
    "{count} stornierte Transaktion(en)"
  ],
  "{count} reversed entry(ies)": [
    "{count} قيود معكوسة",
    "{count} wycofanych wpisów",
    "{count} stornierte Buchung(en)"
  ],
  "Reconciliation Adjustment": [
    "تسوية المطابقة",
    "Korekta uzgodnienia",
    "Abstimmungsanpassung"
  ],
  "Audit Correction": [
    "تصحيح تدقيق",
    "Korekta audytowa",
    "Prüfungskorrektur"
  ],
  "Official audit correction ({reason})": [
    "تصحيح تدقيق رسمي ({reason})",
    "Oficjalna korekta audytowa ({reason})",
    "Offizielle Prüfungskorrektur ({reason})"
  ],
  "Reconciliation adjustment ({reason})": [
    "تسوية مطابقة ({reason})",
    "Korekta uzgodnienia ({reason})",
    "Abstimmungsanpassung ({reason})"
  ],
  "Due from Partner": [
    "مستحق على الشريك",
    "Należność od partnera",
    "Vom Partner geschuldet"
  ],
  "Balance Due": [
    "المبلغ المستحق",
    "Kwota do zapłaty",
    "Fälliger Saldo"
  ],
  "Outstanding balance at the start of this period.": [
    "الرصيد القائم في بداية هذه الفترة.",
    "Zaległe saldo na początku tego okresu.",
    "Ausstehender Saldo zu Beginn dieser Periode."
  ],
  "Outstanding balance partner owed at the start of this period.": [
    "الرصيد القائم المستحق على الشريك في بداية هذه الفترة.",
    "Zaległe saldo należne od partnera na początku tego okresu.",
    "Ausstehender Saldo, den der Partner zu Beginn dieser Periode schuldete."
  ],
  "Credit balance in your favor at the start of this period.": [
    "رصيد دائن لصالحك في بداية هذه الفترة.",
    "Saldo dodatnie na Twoją korzyść na początku tego okresu.",
    "Guthaben zu Ihren Gunsten zu Beginn dieser Periode."
  ],
  "Credit balance owed to partner at the start of this period.": [
    "رصيد دائن مستحق للشريك في بداية هذه الفترة.",
    "Saldo kredytowe należne partnerowi na początku tego okresu.",
    "Dem Partner geschuldetes Guthaben zu Beginn dieser Periode."
  ],
  "Account had a zero balance at the start of this period.": [
    "كان رصيد الحساب صفراً في بداية هذه الفترة.",
    "Konto miało saldo zerowe na początku tego okresu.",
    "Das Konto hatte zu Beginn dieser Periode einen ausgeglichenen Saldo."
  ],
  "Charges Added": [
    "رسوم مضافة",
    "Dodane opłaty",
    "Gebühren hinzugefügt"
  ],
  "Payments / Credits": [
    "المدفوعات / التسويات",
    "Płatności / Kredyty",
    "Zahlungen / Gutschriften"
  ],
  "Total new charges added {amount} this period.": [
    "إجمالي الرسوم الجديدة المضافة {amount} لهذه الفترة.",
    "Łącznie dodano nowe opłaty w wysokości {amount} w tym okresie.",
    "In diesem Zeitraum wurden insgesamt {amount} neue Gebühren erhoben."
  ],
  "Payments and collections reduced the balance by {amount}.": [
    "المدفوعات والتحصيلات خفضت الرصيد بمقدار {amount}.",
    "Płatności i pobrania zmniejszyły saldo o {amount}.",
    "Zahlungen und Einzüge reduzierten den Saldo um {amount}."
  ],
  "No net change across this period's activity.": [
    "لا يوجد تغير صافٍ في حركة هذه الفترة.",
    "Brak zmian netto w działalności w tym okresie.",
    "Keine Nettoveränderung der Aktivitäten in dieser Periode."
  ],
  "Amount Due": [
    "المبلغ المستحق",
    "Kwota do zapłaty",
    "Fälliger Betrag"
  ],
  "Account Credit": [
    "رصيد الحساب الدائن",
    "Środki na koncie",
    "Kontoguthaben"
  ],
  "Partner Credit": [
    "رصيد الشريك الدائن",
    "Kredyt partnera",
    "Partner-Guthaben"
  ],
  "Total balance due for settlement for this period.": [
    "إجمالي الرصيد المستحق للتسوية عن هذه الفترة.",
    "Całkowite saldo należne do rozliczenia za ten okres.",
    "Zur Abrechnung für diese Periode fälliger Gesamtsaldo."
  ],
  "Total balance owed by partner for settlement for this period.": [
    "إجمالي الرصيد المستحق على الشريك للتسوية عن هذه الفترة.",
    "Całkowite saldo należne od partnera do rozliczenia za ten okres.",
    "Vom Partner zur Abrechnung für diese Periode geschuldeter Gesamtsaldo."
  ],
  "Credit balance in your favor for this period.": [
    "رصيد دائن لصالحك عن هذه الفترة.",
    "Saldo dodatnie na Twoją korzyść za ten okres.",
    "Guthaben zu Ihren Gunsten für diese Periode."
  ],
  "Credit balance owed to partner for this period.": [
    "رصيد دائن مستحق للشريك عن هذه الفترة.",
    "Saldo kredytowe należne partnerowi za ten okres.",
    "Dem Partner für diese Periode geschuldetes Guthaben."
  ],
  "Please arrange bank transfer for the ending balance by your payment deadline.": [
    "يرجى ترتيب تحويل بنكي للرصيد الختامي قبل حلول موعد السداد المحدد.",
    "Prosimy o wykonanie przelewu bankowego na kwotę salda końcowego do terminu płatności.",
    "Bitte veranlassen Sie bis zu Ihrem Zahlungstermin eine Banküberweisung für den Schlusssaldo."
  ],
  "Partner has an outstanding ending balance for this period.": [
    "يوجد على الشريك رصيد ختامي مستحق لهذه الفترة.",
    "Partner posiada zaległe saldo końcowe za ten okres.",
    "Der Partner hat für diese Periode einen ausstehenden Schlusssaldo."
  ],
  "By accepting, you agree with the amounts shown. This does not make a payment.": [
    "بقبولك، أنت توافق على المبالغ الموضحة. هذا الإجراء لا يقوم بسداد المبلغ.",
    "Akceptując, zgadzasz się z przedstawionymi kwotami. Nie stanowi to dokonania płatności.",
    "Mit der Annahme stimmen Sie den ausgewiesenen Beträgen zu. Dies löst keine Zahlung aus."
  ],
  "Accept Statement": [
    "قبول كشف الحساب",
    "Zaakceptuj rozliczenie",
    "Abrechnung annehmen"
  ],
  "Today's Live Finance Standing (Separate from Statement):": [
    "الوضع المالي المباشر اليوم (منفصل عن كشف الحساب):",
    "Bieżące saldo w Finansach (oddzielne od rozliczenia):",
    "Heutiger Live-Finanzstatus (unabhängig von der Abrechnung):"
  ],
  "Statements remain frozen historical records of their period. Activity outside this statement period is reflected only in today's live balance.": [
    "تبقى كشوف الحسابات سجلات تاريخية مجمدة لفتراتها. العمليات خارج فترة هذا الكشف تنعكس فقط في الرصيد المباشر اليوم.",
    "Rozliczenia pozostają zamrożonymi zapisami historycznymi za dany okres. Aktywność poza tym okresem znajduje odzwierciedlenie wyłącznie w bieżącym saldzie.",
    "Abrechnungen bleiben unveränderliche historische Datensätze ihres Zeitraums. Vorgänge außerhalb dieses Zeitraums spiegeln sich nur im heutigen Live-Saldo wider."
  ],
  "Statement Fully Settled": [
    "كشف الحساب مسوى بالكامل",
    "Rozliczenie w pełni uregulowane",
    "Abrechnung vollständig ausgeglichen"
  ],
  "Please arrange bank transfer for the balance at end by your payment deadline.": [
    "يرجى ترتيب تحويل بنكي للمبلغ الختامي بحلول الموعد النهائي للدفع.",
    "Prosimy o zorganizowanie przelewu bankowego na kwotę końcową do terminu płatności.",
    "Bitte veranlassen Sie bis zu Ihrem Zahlungstermin eine Banküberweisung für den Endsaldo."
  ],
  "Partner has an outstanding balance at end for this period.": [
    "الشريك لديه رصيد مستحق عند الانتهاء عن هذه الفترة.",
    "Partner ma otwarte saldo końcowe za ten okres.",
    "Der Partner weist für diesen Zeitraum einen offenen Endsaldo auf."
  ],
  "Credit balance can be transferred to Wallet once cleared.": [
    "يمكن تحويل الرصيد الدائن إلى المحفظة بمجرد تصفيته.",
    "Dodatnie saldo można przenieść do Portfela po rozliczeniu.",
    "Guthabensaldo kann nach Freigabe in das Wallet übertragen werden."
  ],
  "Commercial credit owed to partner for this period.": [
    "رصيد تجاري دائن مستحق للشريك عن هذه الفترة.",
    "Kredyt handlowy należny partnerowi za ten okres.",
    "Dem Partner geschuldetes Geschäftsguthaben für diesen Zeitraum."
  ],
  "Zero balance remaining for this statement period.": [
    "الرصيد المتبقي صفر لفترة كشف الحساب هذه.",
    "Pozostało zerowe saldo dla tego okresu rozliczeniowego.",
    "Verbleibender Saldo für diesen Abrechnungszeitraum ist null."
  ],
  "No movement lines recorded in this statement period.": [
    "لا توجد حركات مسجلة في فترة كشف الحساب هذه.",
    "Brak zarejestrowanych operacji w tym okresie rozliczeniowym.",
    "Keine Bewegungspositionen in diesem Abrechnungszeitraum erfasst."
  ],
  "Reconciliation Mismatch": [
    "عدم تطابق في المطابقة",
    "Niezgodność rozliczenia",
    "Abstimmungsdiskrepanz"
  ],
  "Warning: Statement balance differs from the sum of starting balance and period movements.": [
    "تحذير: رصيد كشف الحساب يختلف عن مجموع الرصيد الافتتاحي وحركات الفترة.",
    "Ostrzeżenie: Saldo rozliczenia różni się od sumy salda początkowego i operacji okresu.",
    "Warnung: Abrechnungssaldo weicht von der Summe aus Anfangssaldo und Periodenbewegungen ab."
  ],
  "Current Account Balance:": [
    "رصيد الحساب الحالي:",
    "Bieżące saldo konta:",
    "Aktueller Kontostand:"
  ],
  "Current Account Balance": [
    "رصيد الحساب الحالي",
    "Bieżące saldo konta",
    "Aktueller Kontostand"
  ],
  "{count} payment(s) collected from guests": [
    "{count} مدفوعات محصلة من الضيوف",
    "{count} wpłat(y) pobranych od gości",
    "{count} von Gästen eingezogene Zahlung(en)"
  ],
  "ZERO BALANCE": [
    "رصيد صفر",
    "ZEROWE SALDO",
    "NULLSALDO"
  ],
  "Zero Balance Statement": [
    "كشف حساب برصيد صفر",
    "Rozliczenie o zerowym saldzie",
    "Abrechnung mit Nullsaldo"
  ],
  "ZERO": [
    "صفر",
    "ZERO",
    "NULL"
  ],
  "Net activity added {amount} to the statement balance.": [
    "النشاط الصافي أضاف {amount} إلى رصيد كشف الحساب.",
    "Aktywność netto zwiększyła saldo rozliczenia o {amount}.",
    "Die Nettoaktivität hat den Abrechnungssaldo um {amount} erhöht."
  ],
  "Net activity reduced the statement balance by {amount}": [
    "النشاط الصافي خفّض رصيد كشف الحساب بمقدار {amount}.",
    "Aktywność netto zmniejszyła saldo rozliczenia o {amount}.",
    "Die Nettoaktivität hat den Abrechnungssaldo um {amount} verringert."
  ],
  "Net activity reduced the statement balance by {amount}.": [
    "النشاط الصافي خفّض رصيد كشف الحساب بمقدار {amount}.",
    "Aktywność netto zmniejszyła saldo rozliczenia o {amount}.",
    "Die Nettoaktivität hat den Abrechnungssaldo um {amount} verringert."
  ],
  "Sweep Credits to Wallets": [
    "تحويل الأرصدة إلى المحافظ",
    "Przenieś środki do Portfeli",
    "Guthaben in Wallets übertragen"
  ],
  "Sweeping to Wallets...": [
    "جاري التحويل إلى المحافظ...",
    "Przenoszenie do Portfeli...",
    "Wird in Wallets übertragen..."
  ],
  "Sweep to Partner Wallet": [
    "تحويل إلى محفظة الشريك",
    "Przenieś do Portfela partnera",
    "In Partner-Wallet übertragen"
  ],
  "Sweeping to Wallet...": [
    "جاري التحويل إلى المحفظة...",
    "Przenoszenie do Portfela...",
    "Wird in Wallet übertragen..."
  ],
  "Successfully swept credits: {count} partner(s) settled, ${total} USD transferred to liquid wallets.": [
    "تمت تسوية الأرصدة بنجاح: تسوية {count} شريك(شركاء)، وتم تحويل ${total} دولار إلى المحافظ النقدية.",
    "Pomyślnie przeniesiono środki: rozliczono {count} partnerów, ${total} USD przekazano do portfeli.",
    "Guthaben erfolgreich übertragen: {count} Partner abgerechnet, ${total} USD in Wallets übertragen."
  ],
  "Commercial credit of ${total} USD successfully transferred to partner wallet.": [
    "تم تحويل الرصيد التجاري بقيمة ${total} دولار بنجاح إلى محفظة الشريك.",
    "Kredyt handlowy w wysokości ${total} USD pomyślnie przeniesiony do portfela partnera.",
    "Geschäftsguthaben von ${total} USD erfolgreich in Partner-Wallet übertragen."
  ],
  "Failed to sweep commercial credits.": [
    "فشل في تحويل الأرصدة التجارية.",
    "Nie udało się przenieść kredytów handlowych.",
    "Geschäftsguthaben konnte nicht übertragen werden."
  ],
  "Failed to sweep partner commercial credit.": [
    "فشل في تحويل الرصيد التجاري للشريك.",
    "Nie udało się przenieść kredytu handlowego partnera.",
    "Geschäftsguthaben des Partners konnte nicht übertragen werden."
  ],
  "Pay Balance": [
    "سداد الرصيد",
    "Zapłać saldo",
    "Saldo begleichen"
  ],
  "Submit Payment Proof": [
    "إرسال إثبات الدفع",
    "Prześlij dowód wpłaty",
    "Zahlungsnachweis einreichen"
  ],
  "Submit Finance Payment Proof": [
    "إرسال إثبات سداد الرصيد المالي",
    "Prześlij dowód spłaty salda finansowego",
    "Zahlungsnachweis für Finanzsaldo einreichen"
  ],
  "Submit your bank transfer or wire proof to clear your outstanding commercial balance.": [
    "أرسل إثبات التحويل البنكي لتسوية رصيدك التجاري المستحق.",
    "Prześlij potwierdzenie przelewu bankowego, aby uregulować zaległe saldo handlowe.",
    "Reichen Sie Ihren Überweisungsbeleg ein, um Ihren offenen Geschäftssaldo auszugleichen."
  ],
  "Payment Requests": [
    "طلبات السداد",
    "Wnioski o płatność",
    "Zahlungsanfragen"
  ],
  "Payment Proofs": [
    "إثباتات الدفع",
    "Dowody wpłat",
    "Zahlungsnachweise"
  ],
  "Financial Overview": [
    "الملخص المالي",
    "Przegląd finansowy",
    "Finanzübersicht"
  ],
  "Review Proofs": [
    "مراجعة الإثباتات",
    "Przejrzyj dowody wpłat",
    "Nachweise prüfen"
  ],
  "You have {count} partner payment proof(s) awaiting review.": [
    "لديك {count} إثبات(ات) دفع بانتظار المراجعة والاعتماد.",
    "Masz {count} dowód/dowody wpłaty oczekujące na weryfikację.",
    "Sie haben {count} Zahlungsnachweis(e) zur Überprüfung vorliegen."
  ],
  "No payment proofs submitted yet. Use 'Submit Payment Proof' above to upload your bank transfer slip.": [
    "لم يتم إرسال أي إثباتات دفع بعد. استخدم زر 'إرسال إثبات الدفع' أعلاه لإرفاق إيصال التحويل البنكي.",
    "Nie przesłano jeszcze żadnych dowodów wpłaty. Użyj przycisku 'Prześlij dowód wpłaty' powyżej, aby dołączyć potwierdzenie przelewu.",
    "Noch keine Zahlungsnachweise eingereicht. Verwenden Sie oben 'Zahlungsnachweis einreichen', um Ihren Überweisungsbeleg hochzuladen."
  ],
  "Dispute ID & Date": [
    "رقم وتاريخ النزاع",
    "ID sporu i data",
    "Konflikt-ID und Datum"
  ],
  "Subject & Target": [
    "الموضوع والسجل المرتبط",
    "Temat i cel",
    "Betreff und Bezug"
  ],
  "Opened By": [
    "مقدم الطلب",
    "Otworzone przez",
    "Eröffnet von"
  ],
  "Pending Review": [
    "قيد المراجعة",
    "Oczekuje na weryfikację",
    "Wartet auf Prüfung"
  ],
  "Approved & Credited": [
    "معتمد ومضاف للحساب",
    "Zatwierdzone i zaksięgowane",
    "Genehmigt und gutgeschrieben"
  ],
  "Awaiting Verification": [
    "بانتظار التحقق",
    "Oczekiwanie na weryfikację",
    "Wartet auf Bestätigung"
  ],
  "Wire / Transaction Reference": [
    "مرجع التحويل / المعاملة",
    "Numer referencyjny przelewu / transakcji",
    "Überweisungs- / Transaktionsreferenz"
  ],
  "e.g. WIRE-89218 or Bank TXN ID": [
    "مثال: WIRE-89218 أو رقم المعاملة البنكية",
    "np. WIRE-89218 lub ID transakcji bankowej",
    "z. B. WIRE-89218 oder Bank-Transaktions-ID"
  ],
  "Payment proof (bank slip/document) is mandatory.": [
    "إثبات الدفع (الإيصال أو المستند البنكي) إلزامي.",
    "Dowód wpłaty (potwierdzenie bankowe/dokument) jest obowiązkowy.",
    "Zahlungsnachweis (Bankbeleg/Dokument) ist erforderlich."
  ],
  "Payment proof submitted successfully. Platform administrators have been notified to verify and credit your balance.": [
    "تم إرسال إثبات الدفع بنجاح. تم إشعار مسؤولي المنصة للتحقق وإضافة المبلغ إلى رصيدك.",
    "Dowód wpłaty został pomyślnie przesłany. Administratorzy platformy zostali powiadomieni o konieczności weryfikacji i zaksięgowania salda.",
    "Zahlungsnachweis erfolgreich eingereicht. Die Plattform-Administratoren wurden benachrichtigt, um Ihr Saldo zu prüfen und gutzuschreiben."
  ],
  "Approve Payment": [
    "اعتماد الدفعة",
    "Zatwierdź płatność",
    "Zahlung genehmigen"
  ],
  "Decline Request": [
    "رفض الطلب",
    "Odrzuć wniosek",
    "Anfrage ablehnen"
  ],
  "Decline Payment Request": [
    "رفض طلب السداد",
    "Odrzuć wniosek o płatność",
    "Zahlungsanfrage ablehnen"
  ],
  "Explain why this payment request cannot be approved (e.g. funds not received in bank statement, receipt unreadable, incorrect amount)...": [
    "اشرح سبب عدم إمكانية اعتماد طلب السداد (مثال: لم يتم استلام الأموال في كشف الحساب، الإيصال غير مقروء، المبلغ غير مطابق)...",
    "Wyjaśnij, dlaczego ten wniosek o płatność nie może zostać zatwierdzony (np. brak środków na wyciągu bankowym, nieczytelne potwierdzenie, nieprawidłowa kwota)...",
    "Erklären Sie, warum diese Zahlungsanfrage nicht genehmigt werden kann (z. B. kein Zahlungseingang auf dem Kontoauszug, Beleg unleserlich, falscher Betrag)..."
  ],
  "Please provide a reason for declining this payment request (minimum 5 characters).": [
    "يرجى كتابة سبب رفض طلب السداد (5 أحرف كحد أدنى).",
    "Proszę podać powód odrzucenia tego wniosku o płatność (minimum 5 znaków).",
    "Bitte geben Sie einen Grund für die Ablehnung dieser Zahlungsanfrage an (mindestens 5 Zeichen)."
  ],
  "Confirm & Credit Balance": [
    "تأكيد وإضافة الرصيد",
    "Potwierdź i zaksięguj saldo",
    "Bestätigen und Saldo gutschreiben"
  ],
  "Payment request approved and posted to ledger.": [
    "تم اعتماد طلب السداد وقيده في السجل المالي.",
    "Wniosek o płatność zatwierdzony i zaksięgowany w księdze.",
    "Zahlungsanfrage genehmigt und im Hauptbuch verbucht."
  ],
  "Payment request declined.": [
    "تم رفض طلب السداد.",
    "Wniosek o płatność został odrzucony.",
    "Zahlungsanfrage abgelehnt."
  ],
  "No payment requests submitted yet. Use 'Pay Balance' above to submit your bank transfer proof.": [
    "لم يتم إرسال أي طلبات سداد بعد. استخدم 'سداد الرصيد' أعلاه لإرسال إثبات التحويل البنكي.",
    "Nie przesłano jeszcze żadnych wniosków o płatność. Użyj przycisku „Zapłać saldo” powyżej, aby przesłać potwierdzenie przelewu bankowego.",
    "Noch keine Zahlungsanfragen eingereicht. Verwenden Sie oben „Saldo begleichen“, um Ihren Überweisungsbeleg einzureichen."
  ],
  "No payment requests found matching the selected filters.": [
    "لم يتم العثور على طلبات سداد تطابق معايير البحث.",
    "Nie znaleziono wniosków o płatność pasujących do wybranych filtrów.",
    "Keine Zahlungsanfragen gefunden, die den ausgewählten Filtern entsprechen."
  ],
  "Partner submitted payment proof awaiting verification.": [
    "أرسل الشريك إثبات سداد بانتظار التحقق.",
    "Partner przesłał dowód wpłaty oczekujący na weryfikację.",
    "Partner hat Zahlungsnachweis eingereicht, der auf Prüfung wartet."
  ],
  "Review Requests": [
    "مراجعة الطلبات",
    "Przejrzyj wnioski",
    "Anfragen prüfen"
  ],
  "Payment Receipt Proof": [
    "إثبات إيصال السداد",
    "Dowód potwierdzenia płatności",
    "Zahlungsbelegnachweis"
  ],
  "Decline Reason:": [
    "سبب الرفض:",
    "Powód odrzucenia:",
    "Grund der Ablehnung:"
  ],
  "Submitting payment proof...": [
    "جاري إرسال إثبات الدفع...",
    "Przesyłanie dowodu wpłaty...",
    "Zahlungsnachweis wird eingereicht..."
  ],
  "Approving payment...": [
    "جاري اعتماد الدفعة...",
    "Zatwierdzanie płatności...",
    "Zahlung wird genehmigt..."
  ],
  "Declining payment...": [
    "جاري رفض الدفعة...",
    "Odrzucanie płatności...",
    "Zahlung wird abgelehnt..."
  ],
  "Booking Confirmed": [
    "تأكيد الحجز",
    "Rezerwacja potwierdzona",
    "Buchung bestätigt"
  ],
  "Cash Collected by Driver": [
    "تحصيل نقدي بواسطة السائق",
    "Gotówka pobrana przez kierowcę",
    "Bargeld durch Fahrer eingezogen"
  ],
  "Earnings Added to Wallet": [
    "أرباح مضافة للمحفظة",
    "Zarobki dodane do portfela",
    "Einnahmen zur Wallet hinzugefügt"
  ],
  "Bank Payout": [
    "صرف بنكي",
    "Wypłata bankowa",
    "Bankauszahlung"
  ],
  "Booking Paid via Wallet": [
    "سداد الحجز من المحفظة",
    "Rezerwacja opłacona z portfela",
    "Buchung über Wallet bezahlt"
  ],
  "Charge Reversed": [
    "إلغاء الرسوم / قيد عكسي",
    "Anulowanie opłaty / storno",
    "Gebühr storniert"
  ],
  "Partner Operational Policies": [
    "سياسات التشغيل للشريك",
    "Zasady operacyjne partnera",
    "Betriebsrichtlinien des Partners"
  ],
  "Manage booking wallet requirements, spending freezes, and view accounting ledgers.": [
    "إدارة متطلبات المحفظة للحجوزات، وتجميد الإنفاق، وعرض السجلات المحاسبية.",
    "Zarządzaj wymaganiami portfela dla rezerwacji, blokadami wydatków i przeglądaj księgi rachunkowe.",
    "Verwalten Sie Wallet-Anforderungen für Buchungen, Ausgabensperren und Buchhaltungsjournale."
  ],
  "Partner Bank Account": [
    "الحساب البنكي للشريك",
    "Konto bankowe partnera",
    "Bankkonto des Partners"
  ],
  "Wallet Settlement": [
    "تسوية المحفظة",
    "Rozliczenie portfela",
    "Wallet-Abrechnung"
  ],
  "Platform USD Wallet": [
    "محفظة المنصة بالدولار",
    "Portfel USD na platformie",
    "Plattform-USD-Wallet"
  ],
  "Direct wire transfer": [
    "تحويل بنكي مباشر",
    "Bezpośredni przelew bankowy",
    "Direkte Banküberweisung"
  ],
  "Instant wallet balance sync": [
    "مزامنة فورية لرصيد المحفظة",
    "Błyskawiczna synchronizacja salda portfela",
    "Sofortige Wallet-Guthabensynchronisierung"
  ],
  "Manual Account Adjustment": [
    "تعديل يدوي للحساب",
    "Ręczna korekta konta",
    "Manuelle Kontoanpassung"
  ],
  "Staff recorded ledger correction": [
    "تصحيح محاسبي مسجل بواسطة الإدارة",
    "Korekta księgowa zarejestrowana przez personel",
    "Vom Personal erfasste Buchungskorrektur"
  ],
  "Sent to Bank Account": [
    "مرسل إلى الحساب البنكي",
    "Wysłano na konto bankowe",
    "Auf Bankkonto überwiesen"
  ],
  "Funds sent to partner bank account via wire transfer.": [
    "تم إرسال الأموال إلى الحساب البنكي للشريك عبر تحويل بنكي.",
    "Środki przesłane na konto bankowe partnera przelewem.",
    "Mittel per Banküberweisung an das Partner-Bankkonto gesendet."
  ],
  "Tour revenue automatically moved to your spendable wallet.": [
    "تم نقل إيرادات الجولة تلقائياً إلى محفظتك القابلة للإنفاق.",
    "Przychód z wycieczki automatycznie przeniesiony do portfela.",
    "Toureneinnahmen wurden automatisch in Ihre Wallet übertragen."
  ],
  "Booking fee settled using partner wallet balance.": [
    "تمت تسوية رسوم الحجز باستخدام رصيد محفظة الشريك.",
    "Opłata za rezerwację uregulowana z salda portfela partnera.",
    "Buchungsgebühr mit dem Wallet-Guthaben des Partners beglichen."
  ],
  "Previous booking fee cancelled and credited back.": [
    "تم إلغاء رسوم الحجز السابقة وإعادتها كرصيد.",
    "Poprzednia opłata za rezerwację anulowana i zwrócona.",
    "Vorherige Buchungsgebühr storniert und gutgeschrieben."
  ],
  "Charged to partner balance": [
    "مستحق على حساب الشريك",
    "Obciążono saldo partnera",
    "Dem Partnersaldo belastet"
  ],
  "Charged to your balance": [
    "مستحق على حسابك",
    "Obciążono Twoje saldo",
    "Ihrem Saldo belastet"
  ],
  "Paid toward balance (Cash)": [
    "مسدد من الرصيد (نقداً)",
    "Wpłacono na poczet salda (gotówka)",
    "Auf Saldo eingezahlt (Bargeld)"
  ],
  "Paid toward balance (Bank)": [
    "مسدد من الرصيد (تحويل بنكي)",
    "Wpłacono na poczet salda (przelew)",
    "Auf Saldo eingezahlt (Banküberweisung)"
  ],
  "Paid via Wallet balance": [
    "مسدد من رصيد المحفظة",
    "Opłacono z salda portfela",
    "Über Wallet-Guthaben bezahlt"
  ],
  "Paid from your Wallet": [
    "مسدد من محفظتك",
    "Opłacono z Twojego portfela",
    "Aus Ihrer Wallet bezahlt"
  ],
  "Uncollected cash recharged": [
    "إعادة تقييد نقد غير محصل",
    "Ponownie naliczono niepobraną gotówkę",
    "Nicht eingezogenes Bargeld neu belastet"
  ],
  "Transferred to partner wallet": [
    "محول إلى محفظة الشريك",
    "Przelano do portfela partnera",
    "Auf Partner-Wallet übertragen"
  ],
  "Added to your spendable wallet": [
    "مضاف إلى محفظتك القابلة للإنفاق",
    "Dodano do Twojego portfela",
    "Zu Ihrer Wallet hinzugefügt"
  ],
  "Paid out to partner bank": [
    "محول إلى بنك الشريك",
    "Wypłacono na konto bankowe partnera",
    "Auf Partner-Bankkonto ausgezahlt"
  ],
  "Sent to your bank account": [
    "مرسل إلى حسابك البنكي",
    "Wysłano na Twoje konto bankowe",
    "Auf Ihr Bankkonto überwiesen"
  ],
  "Credit applied to balance": [
    "رصيد دائن مطبق على الحساب",
    "Uznano saldo partnera",
    "Gutschrift auf Saldo angewendet"
  ],
  "Credit applied to your balance": [
    "رصيد دائن مطبق على حسابك",
    "Uznano Twoje saldo",
    "Gutschrift auf Ihr Saldo angewendet"
  ],
  "Debit charged to balance": [
    "رصيد مدين محمل على الحساب",
    "Obciążono saldo",
    "Belastung auf Saldo angewendet"
  ],
  "Debit charged to your balance": [
    "رصيد مدين محمل على حسابك",
    "Obciążono Twoje saldo",
    "Belastung auf Ihr Saldo angewendet"
  ],
  "Date & Transaction Details": [
    "التاريخ وتفاصيل المعاملة",
    "Data i szczegóły transakcji",
    "Datum & Transaktionsdetails"
  ],
  "Status / Action": [
    "الحالة / الإجراء",
    "Status / Działanie",
    "Status / Aktion"
  ],
  "Deposit Added to Wallet": [
    "إيداع مضاف إلى المحفظة",
    "Wpłata dodana do portfela",
    "Einzahlung zur Wallet hinzugefügt"
  ],
  "Deposit Pending Review": [
    "إيداع قيد المراجعة",
    "Wpłata oczekuje na weryfikację",
    "Einzahlung wird geprüft"
  ],
  "Deposit Declined": [
    "تم رفض الإيداع",
    "Wpłata odrzucona",
    "Einzahlung abgelehnt"
  ],
  "Earnings Transferred to Wallet": [
    "تم تحويل الأرباح إلى المحفظة",
    "Środki przeniesione do portfela",
    "Guthaben auf Wallet übertragen"
  ],
  "Transfer Sent to Bank": [
    "تم إرسال التحويل إلى البنك",
    "Przelew wysłany do banku",
    "Überweisung an Bank gesendet"
  ],
  "Bank Transfer in Progress": [
    "التحويل البنكي قيد التنفيذ",
    "Przelew bankowy w toku",
    "Banküberweisung in Bearbeitung"
  ],
  "Bank Withdrawal Request": [
    "طلب سحب بنكي",
    "Wniosek o wypłatę z banku",
    "Auszahlungsantrag"
  ],
  "Withdrawal Returned to Wallet": [
    "تمت إعادة السحب إلى المحفظة",
    "Wypłata zwrócona do portfela",
    "Auszahlung an Wallet zurückgebucht"
  ],
  "Withdrawal Declined": [
    "تم رفض السحب",
    "Wypłata odrzucona",
    "Auszahlung abgelehnt"
  ],
  "Paid for Tour Booking": [
    "دفع لحجز رحلة",
    "Opłacono za rezerwację wycieczki",
    "Für Tourbuchung bezahlt"
  ],
  "Tour Cancellation Refund": [
    "استرداد إلغاء رحلة",
    "Zwrot z tytułu anulowania wycieczki",
    "Erstattung wegen Tourstornierung"
  ],
  "Funds Locked for Tour": [
    "أموال محجوزة لرحلة",
    "Środki zablokowane na wycieczkę",
    "Guthaben für Tour reserviert"
  ],
  "Tour Lock Released": [
    "تم إلغاء حجز أموال الرحلة",
    "Zwolniono blokadę na wycieczkę",
    "Tour-Reservierung freigegeben"
  ],
  "Manual Balance Credit": [
    "إيداع يدوي في الرصيد",
    "Ręczne uznanie salda",
    "Manuelle Kontogutschrift"
  ],
  "Deduction Awaiting Approval": [
    "خصم بانتظار الموافقة",
    "Potrącenie oczekuje na zatwierdzenie",
    "Abzug wartet auf Genehmigung"
  ],
  "Deduction Declined": [
    "تم رفض الخصم",
    "Potrącenie odrzucone",
    "Abzug abgelehnt"
  ],
  "In Transit": [
    "قيد المعالجة البنكية",
    "W trakcie przesyłania",
    "In Überweisung"
  ],
  "Locked": [
    "محجوز",
    "Zablokowane",
    "Gesperrt"
  ],
  "Top-Up": [
    "شحن رصيد",
    "Doładowanie",
    "Aufladung"
  ],
  "Hold": [
    "حجز",
    "Blokada",
    "Reservierung"
  ],
  "Sweep": [
    "تحويل رصيد",
    "Przeniesienie",
    "Übertrag"
  ],
  "Credit Applied to Balance": [
    "تم تطبيق الرصيد الدائن",
    "Kredyt zastosowany do salda",
    "Guthaben auf Saldo angewendet"
  ],
  "Credit Correction Applied": [
    "تم تطبيق تصحيح الرصيد",
    "Zastosowano korektę salda",
    "Guthabenkorrektur angewendet"
  ],
  "Reversed Top-Up Corrected": [
    "تم تصحيح الشحن المسترد",
    "Skorygowano cofnięte doładowanie",
    "Stornierte Aufladung korrigiert"
  ],
  "Financial Recovery Applied": [
    "تم تطبيق الاسترداد المالي",
    "Zastosowano odzyskanie środków",
    "Finanzielle Rückforderung angewendet"
  ],
  "Recovery Case Opened": [
    "تم فتح قضية استرداد",
    "Otwarto sprawę odzyskania środków",
    "Rückforderungsfall eröffnet"
  ],
  "Tour Collection Settled": [
    "تمت تسوية تحصيل الرحلة",
    "Rozliczono pobranie za wycieczkę",
    "Tour-Einzug abgerechnet"
  ],
  "Wallet Activity": [
    "حركة المحفظة",
    "Aktywność portfela",
    "Wallet-Aktivität"
  ],
  "Transaction Details": [
    "تفاصيل المعاملة",
    "Szczegóły transakcji",
    "Transaktionsdetails"
  ],
  "Verify Bank Deposit": [
    "التحقق من الإيداع البنكي",
    "Zweryfikuj wpłatę bankową",
    "Bankeinzahlung überprüfen"
  ],
  "Record Bank Wire Transfer": [
    "تسجيل التحويل البنكي",
    "Zarejestruj przelew bankowy",
    "Banküberweisung erfassen"
  ],
  "Review Partner Withdrawal Request": [
    "مراجعة طلب سحب الشريك",
    "Przejrzyj wniosek partnera o wypłatę",
    "Auszahlungsantrag des Partners prüfen"
  ],
  "Cancel Deposit Request": [
    "إلغاء طلب الإيداع",
    "Anuluj wniosek o wpłatę",
    "Einzahlungsantrag abbrechen"
  ],
  "Cancel Withdrawal Request": [
    "إلغاء طلب السحب",
    "Anuluj wniosek o wypłatę",
    "Auszahlungsantrag abbrechen"
  ],
  "Decline Deposit Request": [
    "رفض طلب الإيداع",
    "Odrzuć wniosek o wpłatę",
    "Einzahlungsantrag ablehnen"
  ],
  "Bank Amount Received": [
    "المبلغ المستلم في البنك",
    "Kwota otrzymana w banku",
    "Erhaltener Bankbetrag"
  ],
  "Incoming Bank Fee": [
    "رسوم بنكية واردة",
    "Przychodząca opłata bankowa",
    "Eingehende Bankgebühr"
  ],
  "Net Wallet Credit (USD)": [
    "صافي رصيد المحفظة (USD)",
    "Kredyt netto w portfelu (USD)",
    "Netto-Wallet-Gutschrift (USD)"
  ],
  "Reason for Declining (Visible to Partner)": [
    "سبب الرفض (مرئي للشريك)",
    "Powód odrzucenia (widoczny dla partnera)",
    "Grund für die Ablehnung (für Partner sichtbar)"
  ],
  "Declining this deposit will notify the partner agency. No funds will be credited to the partner wallet.": [
    "رفض هذا الإيداع سيخطر الشريك. لن يُضاف أي رصيد إلى محفظة الشريك.",
    "Odrzucenie tej wpłaty powiadomi partnera. Żadne środki nie zostaną dodane do portfela partnera.",
    "Die Ablehnung dieser Einzahlung benachrichtigt den Partner. Dem Wallet werden keine Gelder gutgeschrieben."
  ],
  "Accept & Start Bank Transfer": [
    "قبول وبدء التحويل البنكي",
    "Zaakceptuj i rozpocznij przelew bankowy",
    "Akzeptieren & Banküberweisung starten"
  ],
  "Decline Withdrawal Request": [
    "رفض طلب السحب",
    "Odrzuć wniosek o wypłatę",
    "Auszahlungsantrag ablehnen"
  ],
  "Declining will immediately release the reserved funds back to the partner's spendable wallet balance. An audit reason is required.": [
    "سيؤدي الرفض إلى تحرير الأموال المحجوزة فوراً إلى رصيد الشريك القابل للإنفاق. مطلوب سبب للتدقيق.",
    "Odrzucenie natychmiast odblokuje zarezerwowane środki z powrotem do dostępnego salda partnera. Wymagany jest powód audytowy.",
    "Durch die Ablehnung werden die reservierten Mittel sofort wieder für das auszugebende Wallet-Guthaben freigegeben. Ein Audit-Grund ist erforderlich."
  ],
  "Decline Reason (Mandatory)": [
    "سبب الرفض (إلزامي)",
    "Powód odrzucenia (obowiązkowy)",
    "Grund für Ablehnung (Pflichtfeld)"
  ],
  "Bank Wire Transfer Instructions": [
    "تعليمات التحويل البنكي",
    "Instrukcje przelewu bankowego",
    "Anweisungen zur Banküberweisung"
  ],
  "Bank Wire Reference / Transaction ID": [
    "مرجع التحويل البنكي / رقم العملية",
    "Numer referencyjny przelewu / ID transakcji",
    "Banküberweisungsreferenz / Transaktions-ID"
  ],
  "Wire Transfer Fee Deducted by Bank": [
    "رسوم التحويل البنكي المخصومة من البنك",
    "Opłata za przelew potrącona przez bank",
    "Von der Bank abgezogene Überweisungsgebühr"
  ],
  "Net Amount Sent from Bank": [
    "صافي المبلغ المرسل من البنك",
    "Kwota netto wysłana z banku",
    "Tatsächlich überwiesener Nettobetrag"
  ],
  "Confirm Wire Transfer": [
    "تأكيد التحويل البنكي",
    "Potwierdź przelew bankowy",
    "Banküberweisung bestätigen"
  ],
  "Accountant & Ledger Audit Details (Optional)": [
    "تفاصيل تدقيق المحاسب وسجل القيود (اختياري)",
    "Szczegóły audytu księgowego i księgi głównej (opcjonalnie)",
    "Buchhaltungs- & Hauptbuchprüfungsdetails (optional)"
  ],
  "Ledger Action Reason / Database Tag": [
    "سبب قيد الحركة في السجل / علامة قاعدة البيانات",
    "Powód operacji w księdze / tag bazy danych",
    "Hauptbuch-Aktionsgrund / Datenbank-Tag"
  ],
  "Review Request": [
    "مراجعة الطلب",
    "Przejrzyj wniosek",
    "Antrag prüfen"
  ],
  "Complete Payout": [
    "إتمام صرف المبلغ",
    "Zrealizuj wypłatę",
    "Auszahlung abschließen"
  ],
  "Complete Bank Payout": [
    "إتمام التحويل البنكي للشريك",
    "Zrealizuj wypłatę bankową",
    "Bankauszahlung abschließen"
  ],
  "Confirm Bank Transfer": [
    "تأكيد التحويل البنكي",
    "Potwierdź przelew bankowy",
    "Banküberweisung bestätigen"
  ],
  "Execute the bank transfer to the partner's account, then record the bank reference and proof.": [
    "قم بتنفيذ التحويل البنكي إلى حساب الشريك، ثم سجل مرجع البنك وإثبات الدفع.",
    "Wykonaj przelew bankowy na konto partnera, a następnie zarejestruj numer referencyjny i dowód wpłaty.",
    "Führen Sie die Banküberweisung auf das Konto des Partners aus und erfassen Sie anschließend die Bankreferenz und den Beleg."
  ],
  "Record Wire": [
    "تسجيل التحويل",
    "Zarejestruj przelew",
    "Überweisung erfassen"
  ],
  "Execute the bank wire transfer to the partner's account, then record the bank reference and proof.": [
    "قم بتنفيذ التحويل البنكي إلى حساب الشريك، ثم سجل مرجع البنك وإثبات الدفع.",
    "Wykonaj przelew bankowy na konto partnera, a następnie zarejestruj numer referencyjny i dowód wpłaty.",
    "Führen Sie die Banküberweisung auf das Konto des Partners aus und erfassen Sie anschließend die Bankreferenz und den Beleg."
  ],
  "Verify bank transfer evidence and approve credit to partner wallet.": [
    "التحقق من إثبات التحويل البنكي والموافقة على إضافة الرصيد إلى محفظة الشريك.",
    "Zweryfikuj dowód przelewu bankowego i zatwierdź doładowanie portfela partnera.",
    "Überprüfen Sie den Nachweis der Banküberweisung und genehmigen Sie die Gutschrift auf das Partner-Wallet."
  ],
  "Actual amount confirmed on corporate bank statement.": [
    "المبلغ الفعلي المؤكد في كشف حساب البنك للشركة.",
    "Rzeczywista kwota potwierdzona na wyciągu bankowym firmy.",
    "Tatsächlicher auf dem Firmenkontoauszug bestätigter Betrag."
  ],
  "Bank charges deducted before receipt (0 if full amount received).": [
    "الرسوم البنكية المخصومة قبل الاستلام (0 إذا تم استلام كامل المبلغ).",
    "Opłaty bankowe potrącone przed odbiorem (0, jeśli otrzymano pełną kwotę).",
    "Vor Eingang abgezogene Bankgebühren (0, wenn der volle Betrag eingegangen ist)."
  ],
  "Accepting will move this withdrawal to Processing and prepare bank transfer details. Reserved funds remain safely locked.": [
    "الموافقة ستنقل هذا السحب إلى قيد المعالجة وتجهز تفاصيل التحويل البنكي. تبقى الأموال المحجوزة مقفلة بأمان.",
    "Zaakceptowanie przeniesie wypłatę do realizacji i przygotuje dane do przelewu. Zarezerwowane środki pozostaną bezpiecznie zablokowane.",
    "Durch die Annahme wird diese Auszahlung in Bearbeitung gesetzt und die Überweisungsdetails werden vorbereitet. Reservierte Gelder bleiben sicher gesperrt."
  ],
  "Record Guest Collection": [
    "تسجيل تحصيل الضيف",
    "Zarejestruj pobranie od gościa",
    "Gästeinkasso erfassen"
  ],
  "Record cash or card payment received from the guest during the tour.": [
    "تسجيل الدفعة النقدية أو بالبطاقة المستلمة من الضيف أثناء الجولة.",
    "Zarejestruj płatność gotówką lub kartą otrzymaną od gościa podczas wycieczki.",
    "Erfassen Sie Bar- oder Kartenzahlungen, die Sie während der Tour vom Gast erhalten haben."
  ],
  "Record on-tour guest payments, track partner settlement balance, and review payment receipts.": [
    "تسجيل مدفوعات الضيوف أثناء الجولة ومتابعة رصيد تسوية الشريك ومراجعة إيصالات الدفع.",
    "Rejestruj wpłaty gości na wycieczce, śledź saldo rozliczeń z partnerem i sprawdzaj potwierdzenia płatności.",
    "Erfassen Sie Gästezahlungen auf der Tour, verfolgen Sie den Abrechnungssaldo des Partners und prüfen Sie Zahlungsbelege."
  ],
  "View Details": [
    "عرض التفاصيل",
    "Pokaż szczegóły",
    "Details anzeigen"
  ],
  "View full booking details and passenger manifest": [
    "عرض تفاصيل الحجز الكاملة وقائمة الركاب",
    "Pokaż pełne szczegóły rezerwacji i listę pasażerów",
    "Vollständige Buchungsdetails und Passagierliste anzeigen"
  ],
  "Statement Balance Equation:": [
    "معادلة رصيد الكشف:",
    "Równanie salda zestawienia:",
    "Abrechnungssaldo-Gleichung:"
  ],
  "Opening": [
    "الافتتاحي",
    "Początkowe",
    "Anfangssaldo"
  ],
  "Net Activity": [
    "صافي الحركة",
    "Aktywność netto",
    "Nettoaktivität"
  ],
  "Closing Balance": [
    "الرصيد الختامي",
    "Saldo końcowe",
    "Endsaldo"
  ],
  "Amount Due to Fourth Piramida": [
    "المبلغ المستحق لـ Fourth Piramida",
    "Kwota należna Fourth Piramida",
    "An Fourth Piramida fälliger Betrag"
  ],
  "Agency Credit Balance": [
    "رصيد دائن لصالح الوكالة",
    "Saldo dodatnie na korzyść biura",
    "Guthabensaldo der Agentur"
  ],
  "Fully Settled": [
    "مسوى بالكامل",
    "W pełni rozliczone",
    "Vollständig ausgeglichen"
  ],
  "Net Amount": [
    "المبلغ الصافي",
    "Kwota netto",
    "Nettobetrag"
  ],
  "Monthly account statements, excursion charges, and balance settlements.": [
    "كشوف الحسابات الشهرية ورسوم الرحلات وتسويات الأرصدة.",
    "Miesięczne wyciągi z konta, należności za wycieczki i rozliczenia salda.",
    "Monatliche Kontoauszüge, Ausflugskosten und Saldoausgleiche."
  ],
  "Statement Balance:": [
    "رصيد الكشف:",
    "Saldo zestawienia:",
    "Abrechnungssaldo:"
  ],
  "Start": [
    "البداية",
    "Początek",
    "Start"
  ],
  "End": [
    "النهاية",
    "Koniec",
    "Ende"
  ],
  "Total Charges Added:": [
    "إجمالي الرسوم المضافة:",
    "Suma dodanych opłat:",
    "Summe hinzugefügter Gebühren:"
  ],
  "Total Deductions:": [
    "إجمالي الخصومات والسدادات:",
    "Suma potrąceń i wpłat:",
    "Summe Abzüge & Zahlungen:"
  ],
  "Net Period Activity:": [
    "صافي حركة الفترة:",
    "Aktywność netto w okresie:",
    "Netto-Aktivität der Periode:"
  ]
};

export function financeDefaults(locale: string): Readonly<Record<string, string>> {
  const norm = locale.toLowerCase().split("-")[0] ?? locale;
  const multiIndex = ["ar", "pl", "de"].indexOf(norm);
  const multiEntries = multiIndex >= 0
    ? Object.fromEntries(Object.entries(financeMultilingualCopy).map(([k, v]) => [k, v[multiIndex]!]))
    : {};
  if (norm === "ar") {
    return { ...financeArabicCopy, ...multiEntries };
  }
  return multiEntries;
}
