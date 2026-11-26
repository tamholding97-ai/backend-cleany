// What can have pictures (or files), and which kinds. A project adds a line per owner, e.g.
//   product: { table: "products", folder: "products", permission: "products.manage",
//              purposes: { cover: { single: true }, gallery: { max: 10 }, brochure: { single: true, pdf: true } } },
// single: a new file replaces the current one · max: how many at once · pdf: a PDF is accepted besides pictures.
// Files go to storage under `folder`; one row per file in `attachments` (owner_type = the key here).

export interface PurposeRule {
  single?: boolean;
  max?: number;
  pdf?: boolean;
}
export interface OwnerRule {
  /** The table the owner's id is in (checked before upload) */
  table: string;
  folder: string;
  /** Needed to upload or remove its files */
  permission: string;
  purposes: Record<string, PurposeRule>;
}

export const OWNERS: Record<string, OwnerRule> = {
  // An app user's profile photo, set or removed by an admin
  member: { table: "members", folder: "members", permission: "members.manage", purposes: { photo: { single: true } } },
  // Services & pricing: a category's photo (the app's Home tile and the category page)
  service_category: { table: "service_categories", folder: "catalogue", permission: "catalogue.manage", purposes: { photo: { single: true } } },
  // C108: a service family's photo (the app shows it with the family's name and subtitle)
  service_family: { table: "service_families", folder: "catalogue", permission: "catalogue.manage", purposes: { photo: { single: true } } },
  service_type: { table: "service_types", folder: "catalogue", permission: "catalogue.manage", purposes: { photo: { single: true } } },
  // A company's service: its photo on the company's page in the app (Cleany's, set by the team; a partner's
  // own photos come with its profile, and wait for the team like its new text)
  company_service: { table: "company_services", folder: "services", permission: "catalogue.manage", purposes: { photo: { single: true } } },
  // Customer app -> Offers & news: an offer, news item or tip's picture
  app_update: { table: "app_updates", folder: "app", permission: "appContent.manage", purposes: { photo: { single: true } } },
  // Cleany Shop -> Products & stock: a product's picture, and up to 5 more (Cleany Mart step 2: the app shows them after it)
  shop_product: { table: "shop_products", folder: "shop", permission: "shop.manage", purposes: { photo: { single: true }, gallery: { max: 5 } } },
  // Website -> Website content: a partner logo shown on cleany.qa
  website_logo: { table: "website_logos", folder: "website", permission: "website.manage", purposes: { logo: { single: true } } },
  // Website -> Inquiries & leads: the company profile PDF downloaded from the website (one per language)
  website_profile: { table: "website_profiles", folder: "website", permission: "inquiries.manage", purposes: { pdf: { single: true, pdf: true } } },
  shop_category: { table: "shop_categories", folder: "shop", permission: "shop.manage", purposes: { photo: { single: true } } },
  // Cleany Shop -> Shops (C170): a shop's logo (square) and cover (3:1) in the app's shop list
  shop_store: { table: "shop_stores", folder: "shop", permission: "shop.manage", purposes: { logo: { single: true }, cover: { single: true } } },
};
