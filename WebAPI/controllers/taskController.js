const mongoose = require("mongoose");
const Task = require("../models/Task");
const Project = require("../models/Project");
const TimeLog = require("../models/TimeLog");
const Employee = require("../models/Employee");
const TaskAllocation = require("../models/TaskAllocation");
const sendTaskNotification = require("../utils/notifier");
const { calculateEstimatedHours } = require("../utils/taskHelpers");
const { emitDashboardUpdate, emitToTask } = require("../utils/socket");
const { getToday, now } = require("../utils/dateHelper");
const User = require("../models/User");
const TaskStatus = require("../models/TaskStatus");
const { applyProficiency } = require("../utils/userHelpers");
const { getDefaultTaskProjectTime } = require("../utils/defaultTaskHelper");

const emitEvent = (req, event, data, userIds = []) => {
  const io = req.app.get("socketio");
  if (!io) return;
  if (userIds.length) {
    userIds.forEach((id) => {
      io.to(id.toString()).emit(event, data);
    });
  } else {
    io.emit(event, data);
  }
};

exports.createTask = async (req, res) => {
  try {
    const {
      project,
      title,
      description,
      allocatedTime,
      status,
      activeStatus,
      taskStatus,
    } = req.body;
    if (!title || !project) {
      return res
        .status(400)
        .json({ success: false, message: "Missing required fields" });
    }
    const projectExists = await Project.findById(project);
    if (!projectExists) {
      return res
        .status(404)
        .json({ success: false, message: "Project not found" });
    }

    let statusDoc = null;
    let activeStatusDoc = null;
    let taskStatusDoc = null;

    if (status) {
      statusDoc = await TaskStatus.findOne({
        _id: status,
        type: "status",
        status: "Enable",
      });

      if (!statusDoc) {
        return res.status(400).json({
          success: false,
          message: "Invalid task status",
        });
      }
    }

    if (activeStatus) {
      activeStatusDoc = await TaskStatus.findOne({
        _id: activeStatus,
        type: "activeStatus",
        status: "Enable",
      });

      if (!activeStatusDoc) {
        return res.status(400).json({
          success: false,
          message: "Invalid active status",
        });
      }
    }

    if (taskStatus) {
      taskStatusDoc = await TaskStatus.findOne({
        _id: taskStatus,
        type: "taskStatus",
        status: "Enable",
      });

      if (!taskStatusDoc) {
        return res.status(400).json({
          success: false,
          message: "Invalid live status",
        });
      }
    }
    const estimatedTime = await calculateEstimatedHours(
      projectExists.startDate,
      projectExists.endDate,
    );
    const task = await Task.create({
      title,
      project,
      description,
      estimatedTime,
      allocatedTime: allocatedTime || estimatedTime,
      status,
      activeStatus,
      taskStatus,
    });
    const populatedTask = await task.populate("project");
    await emitToTask(req, populatedTask, "taskChanged", populatedTask);
    emitDashboardUpdate(req);
    return res.status(201).json({
      success: true,
      message: "Task created successfully",
      task: populatedTask,
    });
  } catch (err) {
    console.error(err);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

exports.updateTask = async (req, res) => {
  try {
    const { title, assignedTo, project, priority, allocatedTime, description } =
      req.body;

    if (req.user.role === "Manager") {
      if (!assignedTo) {
        return res.status(403).json({
          success: false,
          message: "Managers can only update task assignments",
        });
      }
    }

    const io = req.app.get("socketio");

    const task = await Task.findById(req.params.id);
    if (!task) {
      return res
        .status(404)
        .json({ success: false, message: "Task not found" });
    }
    const oldAssigneeIds = task.assignedTo.map((id) => id.toString());
    const newAssignedIds = assignedTo
      ? assignedTo.map((id) => id.toString())
      : [];

    const removed = oldAssigneeIds.filter((id) => !newAssignedIds.includes(id));
    // Stop any running timer for employees removed from this task
    if (removed.length) {
      const currentTime = now();

      for (const employeeId of removed) {
        const employee = await Employee.findById(employeeId).select("user");

        if (!employee?.user) continue;

        const runningLog = await TimeLog.findOne({
          user: employee.user,
          task: task._id,
          isRunning: true,
        });

        if (!runningLog) continue;

        const rawSeconds = Math.max(
          0,
          Math.floor((currentTime - new Date(runningLog.startTime)) / 1000),
        );

        if (runningLog.logType === "work") {
          const { adjustedSeconds } = await applyProficiency(
            employee.user,
            rawSeconds,
          );

          runningLog.rawDurationSeconds = rawSeconds;
          runningLog.durationSeconds = adjustedSeconds;
        } else {
          // Break time is stored without proficiency adjustment
          runningLog.rawDurationSeconds = rawSeconds;
          runningLog.durationSeconds = rawSeconds;
        }

        runningLog.endTime = currentTime;
        runningLog.isRunning = false;
        runningLog.action = "Stop";

        await runningLog.save();

        // Immediately update removed employee's dashboard
        emitEvent(req, "timeLogChanged", runningLog, [employee.user]);

        emitEvent(req, "taskChanged", { taskId: task._id }, [employee.user]);
      }
    }
    if (title) task.title = title;
    if (priority) task.priority = priority;
    if (description !== undefined) task.description = description;
    if (project && project !== task.project.toString()) {
      const projectExists = await Project.findById(project);
      if (!projectExists) {
        return res
          .status(404)
          .json({ success: false, message: "Project not found" });
      }
      task.project = project;
      task.estimatedTime = await calculateEstimatedHours(
        projectExists.startDate,
        projectExists.endDate,
      );
    }
    if (assignedTo) {
      task.assignedTo = assignedTo;

      const existingAllocations = await TaskAllocation.find({
        task: task._id,
      });

      const existingEmployeeIds = existingAllocations.map((a) =>
        a.employee.toString(),
      );

      const assignedEmployeeIds = assignedTo.map((id) => id.toString());

      const newAllocations = assignedTo
        .filter((empId) => !existingEmployeeIds.includes(empId.toString()))
        .map((empId) => ({
          task: task._id,
          employee: empId,
          role: "Main",
          priorityOrder: 1,
        }));

      if (newAllocations.length > 0) {
        await TaskAllocation.insertMany(newAllocations);
      }

      emitEvent(req, "allocationChanged", {
        taskId: task._id,
      });

      await TaskAllocation.deleteMany({
        task: task._id,

        employee: {
          $nin: assignedEmployeeIds,
        },
      });
      emitEvent(req, "allocationChanged", {
        taskId: task._id,
      });
    }
    if (allocatedTime !== undefined && !task.isDefault) {
      task.allocatedTime = Number(allocatedTime);
    }
    await task.save();

    // refresh the default task's page when a sibling's hours change
    if (allocatedTime !== undefined && !task.isDefault) {
      const defaultTask = await Task.findOne({
        project: task.project,
        isDefault: true,
      }).populate("project");
      if (defaultTask) {
        await emitToTask(req, defaultTask, "taskChanged", defaultTask);
      }
    }

    const updated = await Task.findById(task._id)
      .populate("project")
      .populate({
        path: "assignedTo",
        populate: { path: "user", select: "name" },
      })
      .populate("timeLogs")
      .populate("status", "name type")
      .populate("activeStatus", "name type")
      .populate("taskStatus", "name type");
    if (assignedTo) {
      const newAssigneeIds = assignedTo.map((id) => id.toString());
      const added = newAssigneeIds.filter((id) => !oldAssigneeIds.includes(id));

      if (added.length) {
        const addedEmps = await Employee.find({ _id: { $in: added } }).populate(
          "user",
        );

        for (const emp of addedEmps) {
          await sendTaskNotification(
            emp.user,
            {
              type: "task",
              message: `A new task "${task.title}" has been assigned to you under project "${updated.project?.title}". Please check it out.`,
              taskId: task._id,
            },
            io,
          );
        }

        emitEvent(
          req,
          "taskChanged",
          updated,
          addedEmps.map((e) => e.user._id),
        );
      }

      if (removed.length) {
        const removedEmps = await Employee.find({
          _id: {
            $in: removed,
          },
        }).populate("user");

        emitEvent(
          req,
          "taskChanged",
          updated,
          removedEmps.map((e) => e.user._id),
        );
      }
    }

    await emitToTask(req, updated, "taskChanged", updated);
    emitDashboardUpdate(req);

    return res.status(200).json({
      success: true,
      message: "Task updated successfully",
      task: updated,
    });
  } catch (err) {
    console.error(err);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

exports.updateTaskStatus = async (req, res) => {
  try {
    const { status, activeStatus, taskStatus } = req.body;
    const task = await Task.findById(req.params.id);

    if (!task) {
      return res.status(404).json({
        success: false,
        message: "Task not found",
      });
    }

    if (task?.isDefault) {
      return res.status(400).json({
        success: false,
        message: "The default project task cannot have its status changed",
      });
    }

    if (status) {
      const statusDoc = await TaskStatus.findOne({
        _id: status,
        type: "status",
        status: "Enable",
      });

      if (!statusDoc) {
        return res.status(400).json({
          success: false,
          message: "Invalid task status",
        });
      }

      task.status = status;
    }

    if (activeStatus) {
      const activeStatusDoc = await TaskStatus.findOne({
        _id: activeStatus,
        type: "activeStatus",
        status: "Enable",
      });

      if (!activeStatusDoc) {
        return res.status(400).json({
          success: false,
          message: "Invalid active status",
        });
      }

      task.activeStatus = activeStatus;
    }

    if (taskStatus) {
      const taskStatusDoc = await TaskStatus.findOne({
        _id: taskStatus,
        type: "taskStatus",
        status: "Enable",
      });

      if (!taskStatusDoc) {
        return res.status(400).json({
          success: false,
          message: "Invalid task status",
        });
      }

      task.taskStatus = taskStatus;
    }

    await task.save();

    const updatedTask = await Task.findById(task._id)
      .populate(
        "project",
        "projectCode title clientName startDate endDate createdAt",
      )
      .populate({
        path: "assignedTo",
        populate: { path: "user", select: "name" },
      })
      .populate("timeLogs")
      .populate("status", "name type")
      .populate("activeStatus", "name type")
      .populate("taskStatus", "name type");

    await emitToTask(req, updatedTask, "taskChanged", updatedTask);
    emitDashboardUpdate(req);

    return res.status(200).json({
      success: true,
      message: "Task status updated",
      task: updatedTask,
    });
  } catch (err) {
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

exports.getAllTasks = async (req, res) => {
  try {
    const {
      search,
      status,
      page = 1,
      limit = 5,
      createdAt,
      startDate,
      endDate,
    } = req.query;

    const projectQuery = { status: "Active" };

    if (search) {
      projectQuery.$or = [
        { projectCode: { $regex: search, $options: "i" } },
        { title: { $regex: search, $options: "i" } },
      ];
    }

    if (createdAt) {
      const dayStart = new Date(createdAt);
      const dayEnd = new Date(createdAt);
      dayEnd.setHours(23, 59, 59, 999);
      projectQuery.createdAt = { $gte: dayStart, $lte: dayEnd };
    }

    if (startDate || endDate) {
      const dateFilter = {};
      if (startDate) {
        const s = new Date(startDate);
        s.setHours(0, 0, 0, 0);
        dateFilter.$gte = s;
      }
      if (endDate) {
        const e = new Date(endDate);
        e.setHours(23, 59, 59, 999);
        dateFilter.$lte = e;
      }
      projectQuery.startDate = dateFilter;
    }

    const skip = (Number(page) - 1) * Number(limit);

    const totalProjects = await Project.countDocuments(projectQuery);
    const paginatedProjects = await Project.find(projectQuery)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit));

    const projectIds = paginatedProjects.map((p) => p._id);

    const taskQuery = { project: { $in: projectIds } };

    if (status && status !== "All") {
      taskQuery.status = status;
    }

    const tasks = await Task.find(taskQuery)
      .populate(
        "project",
        "projectCode title clientName startDate endDate createdAt",
      )
      .populate({
        path: "assignedTo",
        populate: { path: "user", select: "name" },
      })
      .populate("timeLogs")
      .populate("status", "name type")
      .populate("activeStatus", "name type")
      .populate("taskStatus", "name type")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      tasks,
      allProjects: paginatedProjects,
      pagination: {
        totalProjects,
        totalPages: Math.ceil(totalProjects / limit),
        currentPage: Number(page),
        limit: Number(limit),
      },
    });
  } catch (err) {
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

exports.getTaskDetail = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate(
        "project",
        "projectCode title clientName startDate endDate createdAt",
      )
      .populate({
        path: "assignedTo",
        populate: {
          path: "user",
          select: "name",
          populate: {
            path: "employee",
            select: "employeeCode",
          },
        },
      })
      .populate({
        path: "timeLogs",
        populate: {
          path: "user",
          select: "name",
          populate: {
            path: "employee",
            select: "employeeCode",
          },
        },
      })
      .populate("status", "name type")
      .populate("activeStatus", "name type")
      .populate("taskStatus", "name type");

    if (!task) {
      return res.status(404).json({
        success: false,
        message: "Task not found",
      });
    }

    let allocatedTimeOverride = task.allocatedTime || 0;
    let defaultTaskTime = null;

    if (task.isDefault) {
      const siblings = await Task.find({
        project: task.project._id,
        isDefault: { $ne: true },
      })
        .select("allocatedTime")
        .lean();

      allocatedTimeOverride = siblings.reduce(
        (sum, t) => sum + (Number(t.allocatedTime) || 0),
        0,
      );

      defaultTaskTime = await getDefaultTaskProjectTime(
        task.project._id,
        task._id,
      );
    }

    const allocations = await TaskAllocation.find({
      task: task._id,
    })
      .populate({
        path: "employee",
        populate: {
          path: "user",
          select: "name",
        },
      })
      .sort({
        priorityOrder: 1,
      });

    const liveUserIds = new Set(
      (task.timeLogs || [])
        .filter(
          (log) =>
            log.logType === "work" && log.isRunning === true && log.user?._id,
        )
        .map((log) => log.user._id.toString()),
    );

    const allocationsWithLive = allocations.map((allocation) => ({
      ...allocation.toObject(),
      isLive: liveUserIds.has(allocation.employee?.user?._id?.toString()),
    }));

    const totalAllocatedSeconds = allocatedTimeOverride * 3600;
    const contributorMap = new Map();

    (task.timeLogs || []).forEach((log) => {
      if (log.logType !== "work") return;

      const user = log.user;
      if (!user?._id) return;

      const userId = user._id.toString();

      if (!contributorMap.has(userId)) {
        contributorMap.set(userId, {
          id: userId,
          name: user.name || "Unknown",
          code: user?.employee?.employeeCode || "N/A",
          seconds: 0,
          isCurrentlyAssigned: (task.assignedTo || []).some(
            (a) => a?.user?._id?.toString() === userId,
          ),
        });
      }

      contributorMap.get(userId).seconds += log.durationSeconds || 0;
    });

    const historicalContributors = Array.from(contributorMap.values()).map(
      (c) => ({
        ...c,
        percentage:
          totalAllocatedSeconds > 0
            ? ((c.seconds / totalAllocatedSeconds) * 100).toFixed(1)
            : 0,
      }),
    );

    const totalConsumedSeconds = (task.timeLogs || [])
      .filter((log) => log.logType === "work")
      .reduce((sum, log) => sum + (log.durationSeconds || 0), 0);

    const totalConsumedHours = totalConsumedSeconds / 3600;

    const totalRawConsumedSeconds = (task.timeLogs || [])
      .filter((log) => log.logType === "work")
      .reduce((sum, log) => sum + (log.rawDurationSeconds || 0), 0);

    const totalRawConsumedHours = totalRawConsumedSeconds / 3600;

    const taskData = {
      ...task.toObject(),
      allocatedTime: allocatedTimeOverride,
      allocations: allocationsWithLive,
      liveStatus: task?.liveStatus,
      totalConsumedHours:
        defaultTaskTime?.totalConsumedHours ?? totalConsumedHours,
      totalConsumedSeconds:
        defaultTaskTime?.totalConsumedSeconds ?? totalConsumedSeconds,
      totalRawConsumedSeconds:
        defaultTaskTime?.totalRawConsumedSeconds ?? totalRawConsumedSeconds,
      totalRawConsumedHours:
        defaultTaskTime?.totalRawConsumedHours ?? totalRawConsumedHours,
      stats: {
        totalAssigned: task.assignedTo?.length || 0,
        totalHistoricalContributors: historicalContributors.length,
        historicalContributors,
      },
      progressPercent:
        allocatedTimeOverride > 0
          ? +(
              ((defaultTaskTime?.totalConsumedHours ?? totalConsumedHours) /
                allocatedTimeOverride) *
              100
            ).toFixed(1)
          : 0,
    };

    return res.status(200).json({
      success: true,
      task: taskData,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

exports.getTasksByEmployee = async (req, res) => {
  try {
    const employee = await Employee.findOne({
      user: req.params.userId,
    });

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    const user = await User.findById(req.params.userId);

    if (!user || !["Employee", "Manager", "Admin"].includes(user.role)) {
      return res.status(200).json({
        success: true,
        currentlyAssigned: [],
        workedAndAssigned: [],
      });
    }

    const tasksWithLogs = await TimeLog.distinct("task", {
      user: req.params.userId,
    });

    const { liveStatus: filterStatus } = req.query;

    const query = {
      $or: [{ assignedTo: employee._id }, { _id: { $in: tasksWithLogs } }],
    };

    const allRelatedTasks = await Task.find(query)
      .populate("project", "title projectCode")
      .populate("timeLogs")
      .populate("status", "name type")
      .populate("activeStatus", "name type")
      .populate("taskStatus", "name type")
      .sort({ createdAt: -1 });

    const tasksWithStatus = allRelatedTasks.map((task) => {
      const userLogs = (task.timeLogs || []).filter(
        (log) => (log.user?._id || log.user).toString() === req.params.userId,
      );

      const isRunning = userLogs.some(
        (log) => log.isRunning === true && log.logType === "work",
      );

      const hasWorked = userLogs.some(
        (log) => log.logType === "work" && log.durationSeconds > 0,
      );

      let status = "To be started";

      if (isRunning) {
        status = "In progress";
      } else if (hasWorked) {
        status = "Started";
      }

      return {
        ...task.toObject(),
        liveStatus: status,
      };
    });

    let finalTasks = tasksWithStatus;

    if (filterStatus && filterStatus !== "All") {
      const allowed = filterStatus.split(",");

      finalTasks = finalTasks.filter((task) =>
        allowed.includes(task.liveStatus),
      );
    }

    const currentlyAssigned = finalTasks.filter((task) =>
      task.assignedTo?.some((id) => id.toString() === employee._id.toString()),
    );

    return res.status(200).json({
      success: true,
      currentlyAssigned,
      workedAndAssigned: finalTasks,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

exports.getMyTasks = async (req, res) => {
  try {
    const {
      search,
      status,
      taskStatus,
      liveStatus,
      activeStatus,
      page = 1,
      limit = 6,
    } = req.query;

    const employee = await Employee.findOne({ user: req.user._id });

    if (!employee) {
      return res.status(200).json({
        success: true,
        tasks: [],
        pagination: { current: 1, totalPages: 0, totalTasks: 0 },
      });
    }

    const activeProjects = await Project.find({
      status: "Active",
      deleteStatus: "Disable",
    }).select("_id");

    const query = {
      assignedTo: employee._id,
      project: { $in: activeProjects.map((p) => p._id) },
    };

    if (search) {
      const matchingProjects = await Project.find({
        status: "Active",
        deleteStatus: "Disable",
        $or: [
          { projectCode: { $regex: search, $options: "i" } },
          { title: { $regex: search, $options: "i" } },
        ],
      }).select("_id");

      query.$or = [
        { title: { $regex: search, $options: "i" } },
        { project: { $in: matchingProjects.map((p) => p._id) } },
      ];
    }

    if (status && status !== "All") {
      query.status = status.startsWith("!")
        ? { $ne: status.substring(1) }
        : status;
    }

    if (activeStatus && activeStatus !== "All") {
      query.activeStatus = activeStatus.startsWith("!")
        ? { $ne: activeStatus.substring(1) }
        : activeStatus;
    }

    if (taskStatus && taskStatus !== "All") {
      query.taskStatus = taskStatus.startsWith("!")
        ? { $ne: taskStatus.substring(1) }
        : taskStatus;
    }

    const skip = (Number(page) - 1) * Number(limit);

    const tasks = await Task.find(query)
      .populate("project", "projectCode title")
      .populate("timeLogs")
      .populate("status", "name type")
      .populate("activeStatus", "name type")
      .populate("taskStatus", "name type")
      .skip(skip)
      .limit(Number(limit));

    if (!tasks.length) {
      return res.status(200).json({
        success: true,
        tasks: [],
        pagination: {
          current: Number(page),
          totalPages: 0,
          totalTasks: 0,
        },
      });
    }

    const allocations = await TaskAllocation.find({
      employee: employee._id,
    });

    const allocationMap = {};

    allocations.forEach((a) => {
      allocationMap[a.task.toString()] = a;
    });

    const today = getToday(); // 🔥 moved out of the map loop, same value every iteration

    let finalTasks = tasks.map((task) => {
      const totalSeconds = (task.timeLogs || []).reduce(
        (acc, log) => acc + (log.durationSeconds || 0),
        0,
      );

      // 🔥 NEW: today's worked seconds specifically (not all-time total),
      // so the diff compares like-for-like against today's allocation
      const todayWorkedSeconds = (task.timeLogs || [])
        .filter(
          (log) =>
            log.dateString === today &&
            log.logType === "work" &&
            log.user?.toString() === req.user._id.toString(),
        )
        .reduce((acc, log) => {
          if (log.isRunning) {
            const liveSeconds = Math.floor(
              (Date.now() - new Date(log.startTime).getTime()) / 1000,
            );
            return acc + Math.max(0, liveSeconds);
          }
          return acc + (log.rawDurationSeconds || 0);
        }, 0);

      const allocation = allocationMap[task._id.toString()];
      const todayAllocation = allocation?.dailyAllocations?.find(
        (d) => d.date === today,
      );
      const todayAllocatedSeconds = todayAllocation?.allocatedSeconds ?? 0;
      const ah = Math.floor(todayAllocatedSeconds / 3600);
      const am = Math.floor((todayAllocatedSeconds % 3600) / 60);
      const as_ = todayAllocatedSeconds % 60;

      const diffSeconds = Math.max(
        0,
        todayWorkedSeconds - todayAllocatedSeconds,
      );
      const diffH = Math.floor(diffSeconds / 3600);
      const diffM = Math.floor((diffSeconds % 3600) / 60);

      return {
        ...task.toObject(),
        liveStatus: task.liveStatus,
        totalLoggedSeconds: totalSeconds,
        totalConsumedHours: totalSeconds / 3600,
        allocation: allocation
          ? {
              role: allocation.role,
              priorityOrder: allocation.priorityOrder,
              todayAllocatedSeconds,
              todayAllocatedFormatted: `${ah}h ${am}m ${as_}s`,
              diffHours: diffH,
              diffMinutes: diffM,
              diffFormatted: `${diffH}h ${diffM}m`,
            }
          : null,
      };
    });

    finalTasks.sort((a, b) => {
      const aPriority = a.allocation?.priorityOrder || 9999;
      const bPriority = b.allocation?.priorityOrder || 9999;
      return aPriority - bPriority;
    });

    if (liveStatus && liveStatus !== "All") {
      const allowed = liveStatus.split(",");
      finalTasks = finalTasks.filter((t) => allowed.includes(t.liveStatus));
    }

    const total = await Task.countDocuments(query);

    return res.status(200).json({
      success: true,
      tasks: finalTasks,
      pagination: {
        current: Number(page),
        totalPages: Math.ceil(total / Number(limit)),
        totalTasks: total,
      },
    });
  } catch (err) {
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

exports.deleteTask = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const task = await Task.findById(req.params.id).session(session);

    if (!task) {
      await session.abortTransaction();
      return res
        .status(404)
        .json({ success: false, message: "Task not found" });
    }

    const populatedTask = await Task.findById(req.params.id)
      .populate({
        path: "assignedTo",
        select: "user",
      })
      .session(session);

    await Task.deleteOne({ _id: task._id }).session(session);
    await TimeLog.deleteMany({ task: task._id }).session(session);
    await TaskAllocation.deleteMany({ task: task._id }).session(session);

    await session.commitTransaction();

    await emitToTask(req, populatedTask, "taskChanged", {
      taskId: populatedTask._id,
    });
    emitDashboardUpdate(req);

    return res.status(204).send();
  } catch (err) {
    await session.abortTransaction();
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  } finally {
    session.endSession();
  }
};
