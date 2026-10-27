import React, { useState, useMemo } from "react";
import { useGetEmployeeAllocationsQuery } from "../../services/taskAllocationApi";
import Loader from "../../components/Loader";
import PageHeader from "../../components/PageHeader";
import { useSocketEvents } from "../../hooks/useSocketEvents";
import { FiEdit, FiCalendar } from "react-icons/fi";
import AllocationModal from "../../components/AllocationModal";
import useDebounce from "../../hooks/useDebounce";
import { HiOutlineXMark } from "react-icons/hi2";
import { useNavigate } from "react-router-dom";
import TruncateText from "../../components/TruncateText";

const getTodayStr = () => {
  const now = new Date();
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
};

export default function AdminTaskAllocationPage() {
  const [selectedAllocation, setSelectedAllocation] = useState(null);
  const [selectedDate, setSelectedDate] = useState(getTodayStr());
  const [nameFilter, setNameFilter] = useState("");
  const navigate = useNavigate();

  const todayStr = getTodayStr();
  const isToday = selectedDate === todayStr;

  const minDate = useMemo(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 1);
    return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  }, []);

  const debouncedNameFilter = useDebounce(
    nameFilter.length > 1 ? nameFilter : "",
    400,
  );

  const hasActiveFilters = !isToday || nameFilter.length > 0;

  const clearFilters = () => {
    setSelectedDate(todayStr);
    setNameFilter("");
  };

  const {
    data: employees = [],
    isLoading,
    isFetching,
    refetch,
  } = useGetEmployeeAllocationsQuery(
    { date: selectedDate, employeeName: debouncedNameFilter },
    {
      refetchOnMountOrArgChange: true,
      refetchOnFocus: isToday,
      refetchOnReconnect: isToday,
      pollingInterval: isToday ? 30000 : 0,
    }
  );
  useSocketEvents({
    onTaskChange: isToday ? refetch : undefined,
    onAllocationChange: isToday ? refetch : undefined,
    onTimeLogChange: isToday ? refetch : undefined,
  });

  if (isLoading) return <Loader message="Loading task allocations..." />;

  return (
    <>
      {selectedAllocation && (
        <AllocationModal
          allocation={selectedAllocation}
          onClose={() => setSelectedAllocation(null)}
          onSuccess={refetch}
        />
      )}

      <div className="max-w-[1750px] mx-auto min-h-[83vh] bg-slate-100">
        <PageHeader
          title="Task Allocation"
          subtitle="Manage employee task priorities and allocations."
          iconText="T"
        />

        <main className="max-w-[1750px] mx-auto px-4 sm:px-6 lg:px-8 pb-6 sm:pb-10 -mt-6 sm:-mt-10">
          {/* FILTER BAR */}
          <div className="bg-white/90 backdrop-blur-xl border border-slate-200 p-4 sm:p-5 rounded-2xl sm:rounded-[2.5rem] shadow-xl shadow-slate-200/50 mb-6 sm:mb-8 flex flex-wrap items-center gap-3 sm:gap-4">
            <div className="relative flex-1 min-w-[160px] sm:min-w-[200px] group">
              <input
                type="text"
                placeholder="Search by employee..."
                value={nameFilter}
                onChange={(e) => setNameFilter(e.target.value)}
                className="w-full px-4 sm:px-6 py-3 sm:py-3.5 bg-white border border-slate-200 rounded-2xl focus:border-orange-500 focus:ring-4 focus:ring-orange-500/5 outline-none font-bold text-xs transition-all shadow-sm"
              />
            </div>

            <div className="flex items-center gap-2 bg-slate-100/80 px-3 sm:px-4 py-3 sm:py-3.5 rounded-xl border border-slate-200/50 shadow-sm cursor-pointer shrink-0">
              <FiCalendar size={14} className="text-slate-400 shrink-0" />
              <input
                type="date"
                value={selectedDate}
                min={minDate}
                max={todayStr}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="text-[10px] sm:text-[11px] font-black text-slate-600 bg-transparent outline-none cursor-pointer w-[105px] sm:w-auto"
              />
            </div>

            {hasActiveFilters && (
              <button
                onClick={clearFilters}
                className="shadow-sm flex items-center gap-2 px-4 sm:px-6 py-3 sm:py-3.5 text-rose-500 bg-rose-50 hover:bg-rose-100 rounded-xl transition-all font-bold text-xs cursor-pointer shrink-0"
              >
                <HiOutlineXMark size={18} strokeWidth={2.5} />
                <span className="hidden sm:inline">RESET FILTERS</span>
              </button>
            )}

            <div className="flex items-center gap-3 bg-slate-100/80 px-4 py-3 sm:py-3.5 rounded-xl border border-slate-200/50 shadow-sm w-full sm:w-auto sm:ml-auto justify-center sm:justify-start">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest border-r border-slate-300 pr-3">
                Employees
              </span>
              <span className="text-[11px] font-black text-slate-700">
                {employees.length}
              </span>
            </div>
          </div>

          {/* CONTENT */}
          {employees.length === 0 ? (
            <div className="bg-white rounded-[2rem] border border-slate-200 shadow-sm flex flex-col items-center justify-center min-h-[50vh]">
              <div className="py-10 text-center">
                <h3 className="text-lg font-black text-slate-800">
                  {isToday ? "No Active Allocations Found" : "No Allocations Found"}
                </h3>
                <p className="mt-2 text-sm text-slate-600">
                  {isToday
                    ? "No employee task allocations are available yet."
                    : `No employee task allocations are available for ${selectedDate}.`}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 sm:gap-4">
              {employees.map((group) => (
                <div
                  key={group.employee._id}
                  className="bg-white border border-slate-200 shadow-sm overflow-hidden rounded-[1.5rem]"
                >
                  {/* EMPLOYEE NAME */}
                  <div className="px-4 py-3 text-center border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2 rounded-t-[1.5rem]">
                    <button
                      type="button"
                      onClick={() => {
                        if (!group.employee?.user?._id) return;
                        navigate(`/employees/${group.employee.user._id}`);
                      }}
                      className="text-lg font-black uppercase text-slate-900 hover:text-orange-600 transition-colors cursor-pointer text-left"
                    >
                      {group.employee?.user?.name}{" "}
                      {group.employee?.employeeCode
                        ? `(${group.employee?.user?.role} - ${group.employee?.employeeCode})`
                        : `(${group.employee?.user?.role})`}
                    </button>
                    <span className="text-[9px] font-black text-slate-800 uppercase tracking-widest">
                      {group.tasks.length} tasks
                    </span>
                  </div>

                  {/* FIXED HEADER */}
                  <div className="overflow-x-auto custom-scrollbar">
                    <div className="min-w-[720px]">
                      {/* FIXED HEADER */}
                      <table className="w-full table-fixed">
                        <thead className="bg-slate-50 border-b border-slate-200">
                          <tr>
                            <th className="w-[13%] px-2 py-2 text-left text-[10px] uppercase font-black text-slate-500">Project</th>
                            <th className="w-[18%] px-1 py-2 text-left text-[10px] uppercase font-black text-slate-500">Task</th>
                            <th className="w-[15%] px-2 py-2 text-left text-[10px] uppercase font-black text-slate-500">Project Type</th>
                            <th className="w-[7%] px-1 py-2 text-left text-[10px] uppercase font-black text-slate-500">Priority</th>
                            <th className="w-[7%] px-1 py-2 text-left text-[10px] uppercase font-black text-slate-500">Role</th>
                            <th className="w-[11%] px-1 py-2 text-left text-[10px] uppercase font-black text-slate-500">Target Hrs</th>
                            <th className="w-[11%] px-1 py-2 text-left text-[10px] uppercase font-black text-slate-500">Actual Hrs</th>
                            <th className="w-[10%] px-1 py-2 text-left text-[10px] uppercase font-black text-slate-500">Proficiency</th>
                            <th className="w-[8%] px-1 py-2 text-left text-[10px] uppercase font-black text-slate-500">Action</th>
                          </tr>
                        </thead>
                      </table>

                      {/* SCROLLABLE BODY (vertical only now, horizontal handled by parent) */}
                      <div className="overflow-y-auto max-h-[84px] custom-scrollbar">
                        <table className="w-full table-fixed">
                          <tbody>
                            {(() => {
                              const live = group.tasks.find(a => a.isCurrentlyWorking);
                              const sorted = [
                                ...(live ? [live] : []),
                                ...group.tasks.filter(a => a.rowKey !== live?.rowKey),
                              ];
                              return sorted.map((allocation) => (
                                <tr
                                  key={allocation.rowKey}
                                  onClick={() => {
                                    if (!allocation.task?._id) return;
                                    navigate(`/projects/${allocation.task._id}`);
                                  }}
                                  className={`border-t border-slate-100 cursor-pointer hover:bg-orange-50 transition-colors ${allocation.isCurrentlyWorking ? "bg-emerald-100" : ""
                                    }`}
                                  title="View task details"
                                >
                                  <td className="w-[13%] px-2 py-2 flex items-center  gap-2">
                                    {/* <span className="text-[10px] mr-2 font-black text-slate-700 uppercase truncate">
                                      {allocation.task?.project?.title}
                                    </span> */}
                                    <TruncateText
                                      maxWidth="max-w-[95px]"
                                      text={allocation?.task?.project?.title || ""}
                                      className="text-[10px] font-black text-slate-700 uppercase"
                                    />
                                    {allocation.slotCount > 1 && (
                                      <span className="shrink-0 text-[9px] font-black text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100">
                                        Slot {allocation.slotIndex}
                                      </span>
                                    )}
                                  </td>
                                  <td className="w-[18%] px-1 py-2 align-middle">
                                    <div className="flex items-center gap-2">
                                      {/* <p className="text-[10px] font-black text-slate-700 uppercase truncate">
                                        {allocation.task?.title}
                                      </p> */}
                                      <TruncateText
                                        maxWidth="max-w-[105px]"
                                        text={allocation?.task?.title || ""}
                                        className="text-[10px] font-black text-slate-700 uppercase"
                                      />
                                      {allocation.isCurrentlyWorking && (
                                        <span className="inline-flex shrink-0 items-center gap-1 text-[9px] font-black text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100">
                                          <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse inline-block" />
                                          Live
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="w-[15%] px-2 py-2 align-middle">
                                    <p className="text-[10px] font-black text-slate-700 truncate">
                                      {allocation.task?.project?.projectType?.name || ""}
                                    </p>
                                  </td>
                                  <td className="w-[7%] px-2 py-2 align-middle">
                                    <p className="text-[10px] font-black text-slate-700">{allocation.priorityOrder}</p>
                                  </td>
                                  <td className="w-[7%] px-2 py-2 align-middle">
                                    <p className={`text-[10px] font-black ${allocation.role === "Main" ? "text-orange-600" : "text-slate-700"}`}>
                                      {allocation.role}
                                    </p>
                                  </td>
                                  <td className="w-[11%] px-2 py-2 align-middle relative">
                                    <div className="relative inline-block">
                                      {(allocation.diffHours > 0 || allocation.diffMinutes > 0) && (
                                        <span className="absolute -top-3 -right-4 text-[9px] font-bold text-blue-600 leading-none">
                                          +{allocation.diffHours}h {allocation.diffMinutes}m
                                        </span>
                                      )}
                                      <p className="text-[10px] font-black text-slate-700">
                                        {allocation.todayAllocatedFormatted || "0h 0m 0s"}
                                      </p>
                                    </div>
                                  </td>
                                  <td className="w-[11%] px-2 py-3 align-middle">
                                    <p
                                      className={`text-[10px] font-black ${allocation.isOverWorked
                                        ? "text-rose-600"
                                        : "text-emerald-600"
                                        }`}
                                    >
                                      {allocation.todayWorkedFormatted || "0h 0m 0s"}
                                    </p>
                                  </td>
                                  <td className="w-[10%] px-2 py-2 align-middle">
                                    {(() => {
                                      const proficiency = allocation.proficiency;
                                      if (proficiency === null || proficiency === undefined) {
                                        return <p className="text-[10px] font-black text-emerald-600">100%</p>;
                                      }
                                      const colorClass =
                                        proficiency >= 100
                                          ? "text-emerald-600"
                                          : proficiency >= 70
                                            ? "text-amber-600"
                                            : "text-rose-600";
                                      return (
                                        <p className={`text-[10px] font-black ${colorClass}`}>
                                          {proficiency}%
                                        </p>
                                      );
                                    })()}
                                  </td>
                                  <td className="w-[8%] px-2 py-2 align-middle">
                                    {!allocation.isClosedSlot && (
                                      <button onClick={(e) => { e.stopPropagation(); setSelectedAllocation(allocation); }}
                                        className="text-yellow-500 hover:text-yellow-600 rounded-lg transition-all duration-200 active:scale-90 cursor-pointer"
                                      >
                                        <FiEdit size={18} />
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ));
                            })()}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </main >
      </div >
    </>
  );
}