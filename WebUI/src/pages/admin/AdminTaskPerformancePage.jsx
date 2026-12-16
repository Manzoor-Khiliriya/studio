import React, { useState } from "react";
import { useGetTaskPerformanceReportQuery } from "../../services/projectApi";
import Loader from "../../components/Loader";
import PageHeader from "../../components/PageHeader";
import Pagination from "../../components/Pagination";
import { motion, AnimatePresence } from "framer-motion";
import {
  HiChevronDown,
  HiOutlineChartBarSquare,
  HiOutlineMagnifyingGlass,
  HiOutlineXMark,
  HiOutlineExclamationTriangle,
  HiOutlineCalendarDays,
} from "react-icons/hi2";
import { useSocketEvents } from "../../hooks/useSocketEvents";
import useDebounce from "../../hooks/useDebounce";
import CustomDropdown from "../../components/CustomDropdown";
import { useNavigate } from "react-router-dom";
import TruncateText from "../../components/TruncateText";

// --- SUB-COMPONENT: COMPACT PROGRESS BAR WITH BREAKPOINTS ---
const CustomProgressBar = ({ percentage, isOver }) => {
  const breakpoints = [25, 50, 75];
  return (
    <div className="relative w-full">
      <div className="relative h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200/50 shadow-inner">
        {/* Breakpoint Markers */}
        {breakpoints.map((pt) => (
          <div
            key={pt}
            className="absolute top-0 bottom-0 border-r border-slate-300/30 z-20"
            style={{ left: `${pt}%` }}
          />
        ))}

        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${Math.min(percentage, 100)}%` }}
          className={`h-full relative z-10 transition-colors duration-700 ${isOver
            ? "bg-rose-500"
            : percentage > 75
              ? "bg-orange-500"
              : "bg-indigo-600"
            }`}
        />
      </div>
      <div className="flex justify-between w-full px-0.5 mt-0.5 opacity-40 text-[6px] font-black uppercase tracking-tighter">
        <span>0%</span>
        <span>25</span>
        <span>50</span>
        <span>75</span>
        <span>100%</span>
      </div>
    </div>
  );
};

const Metric = ({ label, value, colorClass = "text-slate-700" }) => (
  <div className="flex flex-col items-end min-w-[50px]">
    <span className="text-[7px] font-black text-slate-400 uppercase tracking-tighter leading-none mb-0.5">
      {label}
    </span>
    <span className={`text-[10px] font-black tabular-nums ${colorClass}`}>
      {value}
    </span>
  </div>
);

const AdminTaskPerformancePage = () => {
  const navigate = useNavigate();
  const [expandedProject, setExpandedProject] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [limit, setLimit] = useState(5);

  const debouncedSearch = useDebounce(
    searchTerm.trim().length > 1 ? searchTerm.trim() : "",
    500,
  );

  const { data, isLoading, isFetching, refetch } =
    useGetTaskPerformanceReportQuery({
      page: currentPage,
      limit: limit,
      search: debouncedSearch,
    }, {
      refetchOnMountOrArgChange: true,
    });

  useSocketEvents({
    onTaskChange: refetch,
    onTimeLogChange: refetch,
    onProjectChange: refetch,
  });

  const projectGroups = data?.projects || [];
  const pagination = data?.pagination || { totalPages: 0, totalProjects: 0 };

  if (isLoading) return <Loader message="Accessing Mission Logs..." />;

  return (
    <div className="max-w-[1750px] mx-auto min-h-[83vh] bg-slate-100 font-sans text-slate-900">
      <PageHeader
        title="Project Performance"
        subtitle="Tracking time consumption and budget limits."
      />

      <main className="max-w-[1750px] mx-auto px-8 pb-10 -mt-10">
        {/* --- COMPACT SEARCH BAR --- */}
        <div className="bg-white border border-slate-200 p-5 rounded-[1.5rem] shadow-lg shadow-slate-200/40 mb-6 flex flex-col md:flex-row gap-2 items-center">
          <div className="relative flex-1 w-full group">
            <HiOutlineMagnifyingGlass
              className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-orange-500 transition-colors"
              size={18}
            />
            <input
              type="text"
              placeholder="Search Project Code..."
              className="w-full pl-12 pr-6 py-3.5 bg-white border border-slate-200 rounded-2xl focus:border-orange-500 focus:ring-4 focus:ring-orange-500/5 outline-none font-bold text-xs transition-all shadow-sm group"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          {searchTerm && (
            <button
              onClick={() => setSearchTerm("")}
              className="px-4 py-2 text-rose-600 font-black text-[9px] uppercase hover:underline"
            >
              Clear
            </button>
          )}
        </div>

        {/* --- PROJECT LIST --- */}
        <div className="space-y-2 mb-4">
          {projectGroups.length > 0 ? (
            projectGroups.map((group) => {
              const projectPerc = Number(
                (
                  group.progressPercent ??
                  ((group.totalConsumed / group.totalBudget) * 100 || 0)
                ).toFixed(1)
              );
              const isProjectOver = projectPerc > 100;
              const isExpanded = expandedProject === group._id;

              // Date Calculation
              const subDate = group.endDate ? new Date(group.endDate) : null;
              const formattedDate = subDate
                ? subDate.toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })
                : "N/A";

              return (
                <div
                  key={group._id}
                  className={`bg-white rounded-[1.5rem] border transition-all duration-300 ${isExpanded ? "border-orange-500 shadow-md overflow-hidden" : "border-slate-200"}`}
                >
                  {/* MINI PROJECT HEADER */}
                  <div
                    onClick={() =>
                      setExpandedProject(isExpanded ? null : group._id)
                    }
                    className={`px-5 py-3 flex items-center justify-between cursor-pointer rounded-[1.5rem] ${isExpanded ? "bg-slate-900 text-white" : "hover:bg-slate-50"}`}
                  >
                    <div className="flex items-center gap-4 flex-1">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center ${isExpanded ? "bg-orange-500 text-white" : "bg-slate-100 text-slate-400"}`}
                      >
                        <HiOutlineChartBarSquare size={20} />
                      </div>
                      <div className="min-w-[200px]">
                        {/* <h3 className="font-black text-sm uppercase tracking-tighter italic leading-none">
                          {group.title || "N/A"}
                        </h3> */}
                        <TruncateText
                          text={group.title || "N/A"}
                          maxWidth="max-w-[200px]"
                          className="font-black text-sm uppercase tracking-tighter italic leading-none"
                        />
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-[9px] font-black uppercase opacity-75">
                            {group.taskList?.length || 0} Tasks
                          </span>
                        </div>
                      </div>

                      <div className="w-[160px]">
                        <p
                          className={`text-[9px] font-black text-center uppercase ${isExpanded ? "text-slate-400" : "text-slate-600"}`}
                        >
                          Project Type
                        </p>
                        <p
                          className={`text-[10px] font-black uppercase text-center ${isExpanded ? "text-white" : "text-slate-800"}`}
                        >
                          {group?.projectType || ""}
                        </p>
                      </div>

                      {/* SUBMISSION DATE (HEADER) */}
                      <div>
                        <p
                          className={`text-[9px] font-black text-center uppercase ${isExpanded ? "text-slate-400" : "text-slate-600"}`}
                        >
                          Submission
                        </p>
                        <p
                          className={`text-[10px] font-black uppercase text-center ${isExpanded ? "text-white" : "text-slate-800"}`}
                        >
                          {formattedDate}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-6 flex-1">
                      <div className="hidden lg:flex flex-col items-end min-w-[280px] flex-1">
                        <div className="flex justify-between w-full mb-1">
                          <span className="text-[7px] font-black uppercase opacity-50">
                            Usage
                          </span>
                          <span
                            className={`text-[9px] font-black ${isProjectOver ? "text-rose-400" : isExpanded ? "text-white" : "text-slate-900"}`}
                          >
                            {projectPerc.toFixed(1)}%
                          </span>
                        </div>
                        <CustomProgressBar
                          percentage={projectPerc}
                          isOver={isProjectOver}
                        />
                      </div>
                      <HiChevronDown
                        className={`transition-transform ${isExpanded ? "rotate-180 text-orange-500" : "text-slate-300"}`}
                        size={16}
                      />
                    </div>
                  </div>

                  {/* TASK LIST (EXPANDABLE) */}
                  <AnimatePresence>
                    {isExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="bg-slate-50/50"
                      >
                        <div className="p-4 space-y-2">
                          {group.taskList?.map((task) => {
                            if (!task) return null;

                            const taskPerc = task.progressPercent ?? 0;
                            const isTaskOver = taskPerc > 100;

                            return (
                              <div
                                key={task._id || `${group._id}-${task.title}`}
                                onClick={() => {
                                  if (task._id) {
                                    navigate(`/projects/${task._id}`);
                                  }
                                }}
                                className={`bg-white p-3 rounded-xl border border-slate-200 flex flex-col md:flex-row md:items-center gap-4 ${task._id
                                  ? "cursor-pointer hover:border-orange-300 hover:shadow-sm transition-all"
                                  : ""
                                  }`}>
                                <div className="md:w-1/3 min-w-0">
                                  <h4 className="font-black text-slate-900 text-[11px] uppercase truncate">
                                    {task.title} - {task?.description}
                                  </h4>
                                  <div className="flex items-center gap-1.5 mt-0.5">
                                    <span
                                      className={`w-1 h-1 rounded-full ${isTaskOver ? "bg-rose-500" : "bg-emerald-500"}`}
                                    />
                                    <span className="text-[7px] font-black text-slate-600 uppercase">
                                      {task?.status}
                                    </span>
                                  </div>
                                </div>

                                <div className="w-[680px] flex items-center gap-4">
                                  <CustomProgressBar
                                    percentage={taskPerc}
                                    isOver={isTaskOver}
                                  />
                                  <span
                                    className={`text-[10px] font-black tabular-nums min-w-[30px] text-right ${isTaskOver ? "text-rose-500" : "text-slate-900"}`}
                                  >
                                    {taskPerc.toFixed(1)}%
                                  </span>
                                </div>

                                <div className="flex items-center justify-end gap-5 border-l border-slate-100 pl-5 w-1/4">
                                  <Metric
                                    label="Done"
                                    value={
                                      task.consumedFormatted ||
                                      "0 H 0 M"
                                    }
                                  />
                                  <Metric
                                    label="Target"
                                    value={`${(task.allocatedTime || 0).toFixed(1)} h`}
                                  />
                                  {isTaskOver ? (
                                    <div className="text-right bg-rose-50 px-2 rounded border border-rose-100">
                                      <span className="block text-[6px] font-black text-rose-500 uppercase italic">
                                        Over
                                      </span>

                                      <span className="text-[10px] font-black text-rose-600">
                                        {(() => {
                                          const extraSeconds = Math.max(
                                            0,
                                            Math.round(
                                              ((task.consumedHours || 0) -
                                                (task.allocatedTime || 0)) *
                                              3600
                                            )
                                          );

                                          const hours = Math.floor(extraSeconds / 3600);
                                          const minutes = Math.floor((extraSeconds % 3600) / 60);

                                          return `+${hours} H ${minutes} M`;
                                        })()}
                                      </span>
                                    </div>
                                  ) : (
                                    // Keep your existing Balance section here
                                    <div className="text-right bg-emerald-50 px-2 rounded border border-emerald-100">
                                      <span className="block text-[6px] font-black text-emerald-500 uppercase italic">
                                        Balance
                                      </span>

                                      <span className="text-[10px] font-black text-emerald-600">
                                        {(() => {
                                          const remainingSeconds = Math.max(
                                            0,
                                            Math.round(
                                              ((task.allocatedTime || 0) -
                                                (task.consumedHours || 0)) *
                                              3600
                                            )
                                          );

                                          const hours = Math.floor(remainingSeconds / 3600);
                                          const minutes = Math.floor((remainingSeconds % 3600) / 60);

                                          return `${hours} H ${minutes} M`;
                                        })()}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })
          ) : (
            <div className="bg-white rounded-[2rem] py-20 text-center border-2 border-dashed border-slate-200">
              <p className="text-slate-300 font-black uppercase italic text-sm">
                No Projects Found
              </p>
            </div>
          )}
        </div>

        {/* --- MINI PAGINATION FOOTER --- */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 flex flex-col md:flex-row items-center justify-between gap-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-3 bg-slate-50 px-4 py-2 rounded-2xl border border-slate-100 shadow-sm">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest border-r border-slate-200 pr-3">
                Page Limit
              </span>
              <CustomDropdown
                value={limit.toString()}
                onChange={(val) => {
                  setLimit(Number(val));
                  setCurrentPage(1);
                }}
                options={[5, 10, 25, 50].map((v) => ({
                  label: `${v}`,
                  value: v.toString(),
                }))}
                className="w-10"
                buttonClass="w-full p-1 bg-transparent text-[9px] font-black cursor-pointer text-slate-700 flex items-center gap-2"
              />
            </div>

            {data?.pagination?.totalProjects && (
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-tight ml-2">
                Total {data?.pagination?.totalProjects} projects
              </span>
            )}
          </div>
          <Pagination
            pagination={{
              current: currentPage,
              total: pagination.totalPages,
              count: pagination.totalProjects,
              limit: limit,
            }}
            onPageChange={setCurrentPage}
            loading={isFetching}
            variant="dark"
          />
        </div>
      </main>
    </div>
  );
};

export default AdminTaskPerformancePage;
