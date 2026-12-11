# Global Header Search

The shared workspace header retains Global Search for Admin and Partner. Supported result types are Bookings, Partners, Products, statements, disputes and payment references. Booking searches can match the official reference, lead traveler/contact, Partner reference, tour name and saved pickup hotel text. The retired hotel directory is not a separate search result type.

Partner results are restricted to the authenticated company. Product results respect publication and Partner access; Partner statements exclude unpublished preparation/voided records. The Admin-only Partner directory and customer-collection reference stream are not exposed to Partner users. Partner money-transfer references remain scoped to their company.

Search uses bounded pages, prioritizes exact Booking reference/ID matches and opens supported workspace destinations. Authorization is checked again by the destination API. Preserve this feature when changing navigation or consolidating documents.
