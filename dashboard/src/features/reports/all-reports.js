"use client";

import { reportsService } from "@/services/reports.service";
import { ReportsView } from "./reports-view";

/** Reports: every company (Cleany's team) */
export const AllReports = () => <ReportsView load={reportsService.all} />;
/** The company's own Reports */
export const CompanyReports = () => <ReportsView load={reportsService.company} company />;
