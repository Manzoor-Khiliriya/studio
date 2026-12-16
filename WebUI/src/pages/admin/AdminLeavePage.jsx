import React, { useState, useMemo, useEffect } from "react";
import {
  HiOutlineClipboardDocumentList,
  HiOutlineUserCircle,
  HiOutlineMagnifyingGlass,
  HiOutlineCog6Tooth,
  HiOutlineCalendarDays,
  HiOutlineArrowPath,
  HiOutlineArrowDownTray,
  HiOutlineXMark,
} from "react-icons/hi2";
import { toast } from "react-hot-toast";
import {
  useGetAllLeavesQuery,
  useProcessLeaveMutation,
  useUpdateLeaveSettingsMutation,
  useDeleteLeaveMutation,
  useAdjustAnnualLeaveMutation,
  useGetLeaveSettingsQuery,
} from "../../services/leaveApi";
import Table from "../../components/Table";
import Loader from "../../components/Loader";
import Pagination from "../../components/Pagination";
import ConfirmModal from "../../components/ConfirmModal";
import LeaveModal from "../../components/LeaveModal";
import CommonModal, { InputGroup } from "../../components/CommonModal";
import {
  getAdminLeaveColumns,
  getQuotaColumns,
  getCasualLopColumns,
  getCompensatoryOffColumns,
} from "../../utils/adminLeaveListHelper";
import { useSocketEvents } from "../../hooks/useSocketEvents";
import CustomDropdown from "../../components/CustomDropdown";
import useDebounce from "../../hooks/useDebounce";
import { useSelector } from "react-redux";
import MyLeaveSection from "../../components/MyLeaveSection";
import { useLocation } from "react-router-dom";
import PageHeader from "../../components/PageHeader";

export default function AdminLeavePage() {
  const { user } = useSelector((state) => state.auth);
  const location = useLocation();
  const [leaveTypeFilter, setLeaveTypeFilter] = useState("All");
  const [requestedDates, setRequestedDates] = useState({ from: "", to: "" });
  const [resumeDates, setResumeDates] = useState({ from: "", to: "" });

  const getTabsByRole = (role) => {
    switch (role) {
      case "Admin":
        return [
          {
            id: "requests",
            label: "Leave Requests",
            icon: <HiOutlineClipboardDocumentList size={16} />,
          },
          {
            id: "leave-history",
            label: "Leave History",
            icon: <HiOutlineCalendarDays size={16} />,
          },
          {
            id: "quota",
            label: "Leave Quotas",
            icon: <HiOutlineUserCircle size={16} />,
          },
          {
            id: "lop/lwp",
            label: "LOP/LWP Leaves",
            icon: <HiOutlineCalendarDays size={16} />,
          },
          {
            id: "compensatory-off",
            label: "Compensatory Off",
            icon: <HiOutlineCalendarDays size={16} />,
          },
        ];

      case "Hr Manager":
        return [
          {
            id: "my-leaves",
            label: "My Leaves",
            icon: <HiOutlineUserCircle size={16} />,
          },
          {
            id: "requests",
            label: "Leave Requests",
            icon: <HiOutlineClipboardDocumentList size={16} />,
          },
          {
            id: "leave-history",
            label: "Leave History",
            icon: <HiOutlineCalendarDays size={16} />,
          },
          {
            id: "quota",
            label: "Leave Quotas",
            icon: <HiOutlineUserCircle size={16} />,
          },
          {
            id: "lop/lwp",
            label: "LOP/LWP Leaves",
            icon: <HiOutlineCalendarDays size={16} />,
          },
          {
            id: "compensatory-off",
            label: "Compensatory Off",
            icon: <HiOutlineCalendarDays size={16} />,
          },
        ];

      case "Manager":
      case "Hr Employee":
      case "GAD Manager":
        return [
          {
            id: "my-leaves",
            label: "My Leaves",
            icon: <HiOutlineUserCircle size={16} />,
          },
          {
            id: "requests",
            label: "Leave Requests",
            icon: <HiOutlineClipboardDocumentList size={16} />,
          },
        ];

      case "Employee":
      case "GAD Employee":
      default:
        return [
          {
            id: "my-leaves",
            label: "My Leaves",
            icon: <HiOutlineUserCircle size={16} />,
          },
        ];
    }
  };

  const tabs = getTabsByRole(user?.role);

  const [activeTab, setActiveTab] = useState(
    location.state?.activeTab ||
    (user?.role === "Admin" ? "requests" : "my-leaves")
  );

  const showExtraFilters = ["leave-history", "lop/lwp", "compensatory-off"].includes(activeTab);

  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [statusFilter, setStatusFilter] = useState(
    location.state?.statusFilter || "All"
  );
  const [adjustUser, setAdjustUser] = useState(null);
  const [adjustType, setAdjustType] = useState(null); // 🔥 added
  const [adjustValue, setAdjustValue] = useState(0);

  const [dateRange, setDateRange] = useState(
    location.state?.dateRange || "current-week"
  );
  const [customDates, setCustomDates] = useState({ start: "", end: "" });

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [selectedLeave, setSelectedLeave] = useState(null);

  const [confirmConfig, setConfirmConfig] = useState({
    isOpen: false,
    id: null,
    status: null,
    mode: "status",
    employeeName: "",
  });

  const [configForm, setConfigForm] = useState({
    leaveType: "Sick Leave",
    value: 10,
    carryForwardLimit: 0,
  });

  const debouncedSearch = useDebounce(
    searchQuery.length > 1 ? searchQuery : "",
    400,
  );

  const { data, isLoading, isFetching, refetch } = useGetAllLeavesQuery(
    {
      search: debouncedSearch,
      page,
      limit,
      view: activeTab,
      status: statusFilter,
      leaveType: leaveTypeFilter,
      dateRange: customDates.start && customDates.end ? "custom" : dateRange,
      startDate: customDates.start,
      endDate: customDates.end,
      requestedFrom: requestedDates.from,
      requestedTo: requestedDates.to,
      resumeFrom: resumeDates.from,
      resumeTo: resumeDates.to,
    },
    { refetchOnMountOrArgChange: true, keepUnusedDataFor: 300 },
  );

  const { data: leaveSettings } = useGetLeaveSettingsQuery(undefined, {
    skip: !isSettingsOpen,
  });

  const [processLeave, { isLoading: isProcessing }] = useProcessLeaveMutation();
  const [updateSettings] = useUpdateLeaveSettingsMutation();
  const [deleteLeave, { isLoading: isDeleting }] = useDeleteLeaveMutation();
  const [adjustAnnualLeave] = useAdjustAnnualLeaveMutation();

  useEffect(() => {
    if (!isSettingsOpen || !leaveSettings) return;

    const existing = leaveSettings.find(
      (s) => s.leaveType === configForm.leaveType
    );

    setConfigForm((prev) => ({
      ...prev,
      value:
        prev.leaveType === "Earned Leave"
          ? existing?.accrualRate ?? 0
          : existing?.yearlyQuota ?? 10,
      carryForwardLimit: existing?.carryForwardLimit ?? 0,
    }));
  }, [configForm.leaveType, isSettingsOpen, leaveSettings]);

  useSocketEvents({
    onLeaveChange: refetch,
  });

  const isRangeActive =
    !!(customDates.start && customDates.end) || dateRange !== "all";

  const handleExportCSV = () => {
    if (!data?.leaves || data.leaves.length === 0) {
      return toast.error("No data available to export");
    }

    let csvContent = "";
    const date = new Date()
      .toLocaleDateString("en-GB", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "long",
        year: "numeric",
      })
      .replace(/ /g, "-");

    const slug = (s) =>
      String(s)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");

    const nameParts = ["leave_report", slug(activeTab)];

    if (activeTab !== "quota") {
      // main date filter
      if (customDates.start && customDates.end) {
        nameParts.push(`${customDates.start}_to_${customDates.end}`);
      } else {
        nameParts.push(slug(dateRange));
      }

      if (leaveTypeFilter !== "All") nameParts.push(slug(leaveTypeFilter));
      if (statusFilter !== "All") nameParts.push(slug(statusFilter));

      if (requestedDates.from || requestedDates.to) {
        nameParts.push(`requested_${requestedDates.from || "start"}_to_${requestedDates.to || "end"}`);
      }
      if (resumeDates.from || resumeDates.to) {
        nameParts.push(`resume_${resumeDates.from || "start"}_to_${resumeDates.to || "end"}`);
      }
    }

    if (debouncedSearch) nameParts.push(`search-${slug(debouncedSearch)}`);

    nameParts.push(date);
    const fileName = `${nameParts.join("_")}.csv`;

    if (activeTab === "quota") {
      // 1. Define detailed headers
      const headers = [
        "Employee",
        "Code",
        "Earned (Earned)",
        "Earned (Used)",
        "Earned (Bal)",
        "Casual (Quota)",
        "Casual (Used)",
        "Casual (Bal)",
        "Sick (Quota)",
        "Sick (Used)",
        "Sick (Bal)",
        "Bereavement (Quota)",
        "Bereavement (Used)",
        "Bereavement (Bal)",
        "Paternity (Quota)",
        "Paternity (Used)",
        "Paternity (Bal)",
        "Maternity (Quota)",
        "Maternity (Used)",
        "Maternity (Bal)",
      ];

      const rows = data.leaves.map((r) => {
        const b = r.balances || {};

        return [
          r.employee?.user?.name || "N/A",
          r.employee?.employeeCode || "N/A",
          b["Earned Leave"]?.earned || 0,
          b["Earned Leave"]?.taken || 0,
          b["Earned Leave"]?.remaining || 0,
          b["Casual Leave"]?.quota || 0,
          b["Casual Leave"]?.taken || 0,
          b["Casual Leave"]?.remaining || 0,
          b["Sick Leave"]?.quota || 0,
          b["Sick Leave"]?.taken || 0,
          b["Sick Leave"]?.remaining || 0,
          b["Bereavement Leave"]?.quota || 0,
          b["Bereavement Leave"]?.taken || 0,
          b["Bereavement Leave"]?.remaining || 0,
          b["Paternity Leave"]?.quota || 0,
          b["Paternity Leave"]?.taken || 0,
          b["Paternity Leave"]?.remaining || 0,
          b["Maternity Leave"]?.quota || 0,
          b["Maternity Leave"]?.taken || 0,
          b["Maternity Leave"]?.remaining || 0,
        ];
      });

      // 2. Generate CSV Content
      csvContent = [headers, ...rows].map((e) => e.join(",")).join("\n");
    } else {

      const headers = [
        "Employee",
        "Employee Code",
        "Type",
        "Requested On",
        "Start Date",
        "End Date",
        "Total Duration",
        ...(activeTab !== "requests" && isRangeActive ? ["Cut Off Days"] : []),
        "Resume Date",
        "Status",
      ];

      const rows = data.leaves.map((r) => [
        r.user?.name || "N/A",
        r.user?.employee?.employeeCode || "N/A",
        (r.type || "N/A") + (r.isHalfDay ? ` (Half Day - ${r.halfDaySession})` : ""),
        new Date(r.createdAt).toLocaleDateString("en-IN", {
          timeZone: "Asia/Kolkata",
        }),
        new Date(r.startDate).toLocaleDateString("en-IN", {
          timeZone: "Asia/Kolkata",
        }),
        new Date(r.endDate).toLocaleDateString("en-IN", {
          timeZone: "Asia/Kolkata",
        }),
        `${r.duration ?? 0} days`,
        ...(activeTab !== "requests" && isRangeActive
          ? [r.daysInRange != null ? `${r.daysInRange} days` : "-"]
          : []),
        r.resumeDate
          ? new Date(r.resumeDate).toLocaleDateString("en-IN", {
            timeZone: "Asia/Kolkata",
          })
          : "Not specified",
        r.status || "N/A",
      ]);

      csvContent = [headers, ...rows].map((e) => e.join(",")).join("\n");
    }

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", fileName);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("CSV Exported Successfully");
  };

  // --- HANDLERS ---
  const handleResetFilters = () => {
    setDateRange("current-week");
    setCustomDates({ start: "", end: "" });
    setRequestedDates({ from: "", to: "" });
    setResumeDates({ from: "", to: "" });
    setStatusFilter("All");
    setLeaveTypeFilter("All");
    setPage(1);
  };

  const handleOpenConfirm = (id, newStatus, rowData) => {
    setConfirmConfig({
      isOpen: true,
      id,
      status: newStatus,
      mode: "status",
      employeeName: rowData?.user?.name || "Employee",
    });
  };

  const handleOpenDelete = (id, rowData) => {
    setConfirmConfig({
      isOpen: true,
      id,
      mode: "delete",
      employeeName: rowData?.user?.name || "Record",
    });
  };

  const handleOpenEdit = (leave) => {
    setSelectedLeave(leave);
    setIsEditModalOpen(true);
  };

  const executeAction = async () => {
    const { id, status, mode } = confirmConfig;
    const tId = toast.loading(
      mode === "delete" ? "Deleting record..." : `Updating to ${status}...`,
    );

    try {
      if (mode === "delete") {
        await deleteLeave(id).unwrap();
        toast.success("Record deleted permanently", { id: tId });
      } else {
        await processLeave({ id, status }).unwrap();
        toast.success(`Request ${status}`, { id: tId });
      }
      setConfirmConfig((prev) => ({ ...prev, isOpen: false }));
    } catch (err) {
      toast.error(err.data?.message || "Operation failed", { id: tId });
    }
  };

  const handleUpdateSettings = async (e) => {
    e.preventDefault();
    const tId = toast.loading(`Updating Policy...`);
    try {
      await updateSettings({
        leaveType: configForm.leaveType,
        value: Number(configForm.value),
        carryForwardLimit: Number(configForm.carryForwardLimit),
      }).unwrap();
      toast.success(`Policy updated`, { id: tId });
      setIsSettingsOpen(false);
    } catch (err) {
      toast.error("Update failed", { id: tId });
    }
  };

  const handleAdjustmentSave = async () => {
    const tId = toast.loading("Updating adjustment...");
    try {
      await adjustAnnualLeave({
        userId: adjustUser._id,
        leaveType: adjustType, // 🔥 added
        value: Number(adjustValue),
      }).unwrap();

      toast.success("Adjustment updated", { id: tId });
      setAdjustUser(null);
      setAdjustType(null); // 🔥 added
      refetch();
    } catch (err) {
      toast.error("Failed", { id: tId });
    }
  };

  const columns = useMemo(() => {
    if (activeTab === "requests")
      return getAdminLeaveColumns(
        user?.role,
        user?.id,
        handleOpenConfirm,
        handleOpenEdit,
        handleOpenDelete,
      );
    if (activeTab === "quota")
      return getQuotaColumns((row, type) => {
        setAdjustUser(row);
        setAdjustType(type);
        setAdjustValue(row.balances?.[type]?.adjustment || 0);
      });
    if (activeTab === "compensatory-off")
      return getCompensatoryOffColumns(isRangeActive);
    return getCasualLopColumns(isRangeActive);
  }, [activeTab, isRangeActive]);

  const leaves = data?.view === activeTab ? data.leaves : null;
  const paginationData = data?.pagination || { totalLeaves: 0, totalPages: 1 };
  const isTabLoading = isFetching && data?.view !== activeTab;

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    statusFilter !== "All" ||
    leaveTypeFilter !== "All" ||
    dateRange !== "current-week" ||
    customDates.start !== "" ||
    customDates.end !== "" ||
    requestedDates.from !== "" ||
    requestedDates.to !== "" ||
    resumeDates.from !== "" ||
    resumeDates.to !== "";

  if (isLoading) return <Loader message="Accessing Attendance Matrix..." />;

  return (
    <div className="max-w-[1750px] mx-auto min-h-[83vh] bg-slate-100">
      <PageHeader
        title="Leave Management"
        subtitle="Monitoring personnel availability and policy compliance"
        iconText="L"
        tabs={tabs.map((tab) => ({ id: tab.id, label: tab.label }))}
        activeTab={activeTab}
        onTabChange={(id) => {
          setActiveTab(id);
          setPage(1);
          handleResetFilters();
        }}
      />

      <main className="max-w-[1750px] mx-auto px-8 pb-10 -mt-10">
        {/* FILTERS */}
        {activeTab !== "my-leaves" && (
          <div className="bg-white/90 backdrop-blur-xl border border-slate-200 p-5 rounded-[2.5rem] shadow-xl shadow-slate-200/50 mb-8 flex flex-col gap-4">
            <div className="flex flex-col md:flex-row items-center gap-3">
              <div className="relative flex-1 group w-full">
                <HiOutlineMagnifyingGlass
                  className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-orange-500 transition-colors"
                  size={18}
                />
                <input
                  type="text"
                  placeholder="Search employee by name..."
                  className="w-full pl-12 pr-6 py-3.5 bg-white border border-slate-200 rounded-2xl focus:border-orange-500 focus:ring-4 focus:ring-orange-500/5 outline-none font-bold text-xs transition-all shadow-sm"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                />
              </div>

              {activeTab !== "quota" && (
                <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm w-full md:w-auto">
                  {(activeTab === "leave-history" || activeTab === "requests") && (
                    <CustomDropdown
                      value={leaveTypeFilter}
                      onChange={(val) => { setLeaveTypeFilter(val); setPage(1); }}
                      options={[
                        { label: "All Leave Types", value: "All" },
                        { label: "Without LOP & Comp Off", value: "exclude-special" },
                        { label: "Earned Leave", value: "Earned Leave" },
                        { label: "Sick Leave", value: "Sick Leave" },
                        { label: "Bereavement Leave", value: "Bereavement Leave" },
                        { label: "Paternity Leave", value: "Paternity Leave" },
                        { label: "Maternity Leave", value: "Maternity Leave" },
                        { label: "Casual Leave", value: "Casual Leave" },
                        { label: "Compensatory Off", value: "Compensatory Off" },
                        { label: "LOP", value: "LOP" },
                      ]}
                      className="min-w-[160px]"
                      buttonClass="shadow-sm bg-slate-50 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest rounded-xl text-slate-700 border border-slate-100"
                    />
                  )}
                  {activeTab === "requests" && (
                    <CustomDropdown
                      value={statusFilter}
                      onChange={(val) => {
                        setStatusFilter(val);
                        setPage(1);
                      }}
                      options={[
                        { label: "All Status", value: "All" },
                        { label: "Pending", value: "Pending" },
                        { label: "Approved", value: "Approved" },
                        { label: "Declined", value: "Rejected" },
                      ]}
                      className="min-w-[140px]"
                      buttonClass="shadow-sm bg-slate-50 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest rounded-xl text-slate-700 border border-slate-100"
                    />
                  )}

                  <CustomDropdown
                    value={customDates.start && customDates.end ? "all" : dateRange}
                    onChange={(val) => {
                      setDateRange(val);
                      setCustomDates({ start: "", end: "" });
                      setPage(1);
                    }}
                    options={[
                      { label: "All Timelines", value: "all" },
                      { label: "Today", value: "today" },
                      { label: "Upcoming Leaves", value: "upcoming" },
                      { label: "Current Week", value: "current-week" },
                      { label: "Last Week", value: "last-week" },
                      { label: "Current Month", value: "current-month" },
                      { label: "Last Month", value: "last-month" },
                    ]}
                    className="min-w-[160px]"
                    buttonClass="shadow-sm bg-slate-50 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest rounded-xl text-slate-700 border border-slate-100"
                  />

                  {hasActiveFilters && (
                    <button
                      onClick={() => {
                        setSearchQuery("");
                        handleResetFilters();
                      }}
                      className="shadow-sm flex items-center gap-2 p-2.5 text-rose-500 bg-rose-50 hover:bg-rose-100 rounded-xl transition-all font-bold text-xs cursor-pointer"
                    >
                      <HiOutlineXMark size={18} strokeWidth={2.5} />
                      <span>RESET FILTERS</span>
                    </button>
                  )}
                </div>
              )}

              {(user?.role === "Admin" || user?.role === "Hr Manager") && (
                <div className="flex gap-2">
                  <button
                    onClick={handleExportCSV}
                    className="p-3.5 bg-white text-slate-900 border border-slate-200 rounded-2xl hover:text-orange-600 transition-all cursor-pointer shadow-sm"
                    title="Export to CSV"
                  >
                    <HiOutlineArrowDownTray size={18} />
                  </button>
                  <button
                    onClick={() => {
                      setConfigForm((prev) => ({ ...prev, leaveType: "Sick Leave" }));
                      setIsSettingsOpen(true);
                    }}
                    className="p-3.5 bg-slate-900 text-white rounded-2xl hover:bg-orange-600 transition-all cursor-pointer shadow-lg shadow-slate-200"
                  >
                    <HiOutlineCog6Tooth size={18} />
                  </button>
                </div>
              )}
            </div>

            {activeTab !== "quota" && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-2">
                {/* MAIN DATE RANGE */}
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-black uppercase text-slate-500">
                    {activeTab === "requests" ? "Submitted:" : "Leave Date:"}
                  </span>
                  <input
                    type="date"
                    value={customDates.start}
                    max={customDates.end || undefined}
                    onChange={(e) => {
                      setCustomDates((p) => ({ ...p, start: e.target.value }));
                      setPage(1);
                    }}
                    className="bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold outline-none focus:border-orange-500"
                  />
                  <span className="text-slate-400 text-xs font-black">to</span>
                  <input
                    type="date"
                    value={customDates.end}
                    min={customDates.start || undefined}
                    onChange={(e) => {
                      setCustomDates((p) => ({ ...p, end: e.target.value }));
                      setPage(1);
                    }}
                    className="bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold outline-none focus:border-orange-500"
                  />
                </div>

                {showExtraFilters && (
                  <>
                    {/* REQUESTED DATE */}
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black uppercase text-slate-500">Requested:</span>
                      <input
                        type="date"
                        value={requestedDates.from}
                        max={requestedDates.to || undefined}
                        onChange={(e) => {
                          setRequestedDates((p) => ({ ...p, from: e.target.value }));
                          if (!(customDates.start && customDates.end)) setDateRange("all");
                          setPage(1);
                        }}
                        className="bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold outline-none focus:border-orange-500"
                      />
                      <span className="text-slate-400 text-xs font-black">to</span>
                      <input
                        type="date"
                        value={requestedDates.to}
                        min={requestedDates.from || undefined}
                        onChange={(e) => {
                          setRequestedDates((p) => ({ ...p, to: e.target.value }));
                          if (!(customDates.start && customDates.end)) setDateRange("all");
                          setPage(1);
                        }}
                        className="bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold outline-none focus:border-orange-500"
                      />
                    </div>

                    {/* RESUME DATE */}
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black uppercase text-slate-500">Resume:</span>
                      <input
                        type="date"
                        value={resumeDates.from}
                        max={resumeDates.to || undefined}
                        onChange={(e) => {
                          setResumeDates((p) => ({ ...p, from: e.target.value }));
                          if (!(customDates.start && customDates.end)) setDateRange("all");
                          setPage(1);
                        }}
                        className="bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold outline-none focus:border-orange-500"
                      />
                      <span className="text-slate-400 text-xs font-black">to</span>
                      <input
                        type="date"
                        value={resumeDates.to}
                        min={resumeDates.from || undefined}
                        onChange={(e) => {
                          setResumeDates((p) => ({ ...p, to: e.target.value }));
                          if (!(customDates.start && customDates.end)) setDateRange("all");
                          setPage(1);
                        }}
                        className="bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold outline-none focus:border-orange-500"
                      />
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* TABLE */}
        {activeTab === "my-leaves" ? (
          <MyLeaveSection />
        ) : (
          <div className="bg-white rounded-[2rem] border border-slate-200 shadow-sm overflow-visible flex flex-col group/table">
            <div className={isFetching ? "opacity-50" : "opacity-100"}>
              {isTabLoading || !leaves ? (
                <Loader message="Loading data..." />
              ) : (
                <div className="rounded-t-[2rem] overflow-hidden">
                  <Table
                    columns={columns}
                    data={leaves}
                    emptyMessage="No records found."
                  />
                </div>
              )}
            </div>

            <div className="bg-slate-50/50 p-6 border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-6 rounded-b-[2rem]">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-3 bg-white px-4 py-2 rounded-2xl border border-slate-200 shadow-sm">
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest border-r border-slate-100 pr-3">
                    Page Limit
                  </span>
                  <CustomDropdown
                    value={limit.toString()}
                    onChange={(val) => {
                      setLimit(Number(val));
                      setPage(1);
                    }}
                    options={[5, 10, 25, 50].map((v) => ({
                      label: `${v}`,
                      value: v.toString(),
                    }))}
                    className="w-10"
                    buttonClass="w-full p-1 bg-transparent text-[9px] font-black cursor-pointer text-slate-700 flex items-center gap-2"
                  />
                </div>
                <span className="text-[10px] font-bold text-slate-600 uppercase tracking-tight ml-2">
                  Total {paginationData.totalLeaves} Records
                </span>
              </div>

              <Pagination
                pagination={{
                  current: page,
                  total: paginationData.totalPages,
                  count: paginationData.totalLeaves,
                  limit,
                }}
                onPageChange={(p) => {
                  setPage(p);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                loading={isFetching}
                label="Leaves"
              />
            </div>
          </div>
        )}
      </main>


      {/* --- MODALS --- */}
      <LeaveModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setSelectedLeave(null);
        }}
        initialData={selectedLeave}
        isAdmin={true}
      />

      <ConfirmModal
        isOpen={confirmConfig.isOpen}
        onClose={() => setConfirmConfig((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={executeAction}
        isLoading={isProcessing || isDeleting}
        variant={
          confirmConfig.mode === "delete"
            ? "danger"
            : confirmConfig.status === "Approved"
              ? "success"
              : "danger"
        }
        title={
          confirmConfig.mode === "delete"
            ? "Delete Record"
            : confirmConfig.status === "Approved"
              ? "Approve Request"
              : confirmConfig.status === "Rejected"
                ? "Reject Request"
                : "Update Request"
        }
        message={
          confirmConfig.mode === "delete"
            ? `Permanently delete the leave record for ${confirmConfig.employeeName}? This action is irreversible.`
            : confirmConfig.status === "Approved"
              ? `Approve leave request for ${confirmConfig.employeeName}? This will mark the request as approved.`
              : confirmConfig.status === "Rejected"
                ? `Reject leave request for ${confirmConfig.employeeName}? This action will decline the request.`
                : "Are you sure you want to proceed?"
        }
      />

      <CommonModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        title="Policy Configuration"
        maxWidth="max-w-md"
        onSubmit={handleUpdateSettings}
        submitText="Save"
      >
        <form onSubmit={(e) => e.preventDefault()} className="space-y-4">
          <InputGroup label="Leave Type">
            <CustomDropdown
              value={configForm.leaveType}
              onChange={(val) =>
                setConfigForm({ ...configForm, leaveType: val })
              }
              options={[
                "Earned Leave",
                "Sick Leave",
                "Casual Leave",
                "Bereavement Leave",
                "Paternity Leave",
                "Maternity Leave",
              ]}
              className="w-full"
              buttonClass="form-input text-xs font-bold -pl-6"
            />
          </InputGroup>

          <InputGroup
            label={
              configForm.leaveType === "Earned Leave"
                ? "Days Per Month"
                : "Days Per Year"
            }
          >
            <div className="relative">
              <input
                type="number"
                step="0.5"
                required
                placeholder="e.g. 1.5"
                className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl font-black outline-none text-slate-900 text-lg focus:border-orange-500"
                value={configForm.value}
                onChange={(e) =>
                  setConfigForm({ ...configForm, value: e.target.value })
                }
              />
              <span className="absolute right-10 top-1/2 -translate-y-1/2 text-[12px] font-black text-slate-400 uppercase">
                Days
              </span>
            </div>
          </InputGroup>

          {configForm.leaveType === "Earned Leave" && (
            <InputGroup label="Carry Forward Limit">
              <input
                type="number"
                className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl font-black outline-none text-slate-900 text-lg focus:border-orange-500"
                value={configForm.carryForwardLimit}
                onChange={(e) =>
                  setConfigForm({
                    ...configForm,
                    carryForwardLimit: e.target.value,
                  })
                }
              />
            </InputGroup>
          )}
        </form>
      </CommonModal>

      <CommonModal
        isOpen={!!adjustUser}
        onClose={() => {
          setAdjustUser(null);
          setAdjustType(null); // 🔥 added
        }}
        title={`Adjust ${adjustType || "Leave"}`} // 🔥 dynamic title
        onSubmit={handleAdjustmentSave}
        submitText="Save"
        maxWidth="max-w-sm"
      >
        <InputGroup label="Adjustment (+ / -)">
          <input
            type="number"
            step="0.5"
            value={adjustValue}
            onChange={(e) => setAdjustValue(Number(e.target.value))}
            className="form-input pl-20"
          />
        </InputGroup>
      </CommonModal>
    </div >
  );
}
