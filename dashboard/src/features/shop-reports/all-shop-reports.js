"use client";

import { shopReportsService } from "@/services/shop-reports.service";
import { ShopReportsView } from "./shop-reports-view";

/** Cleany Shop -> Shop reports: every shop (Cleany's team) */
export const AllShopReports = () => <ShopReportsView service={shopReportsService.team} />;
/** A shop's company: its own shops */
export const CompanyShopReports = () => <ShopReportsView service={shopReportsService.company} company />;
