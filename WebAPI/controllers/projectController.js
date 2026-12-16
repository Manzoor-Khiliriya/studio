const Holiday = require("../models/Holiday");
const Project = require("../models/Project");
const Task = require("../models/Task");
const TimeLog = require("../models/TimeLog");
const { formatDate } = require("../utils/dateHelper");
const { getDefaultTaskProjectTime } = require("../utils/defaultTaskHelper");
const { emitDashboardUpdate, emitToProject } = require("../utils/socket");
const { calculateEstimatedHours } = require("../utils/taskHelpers");
const {
  calculateWorkingDaysFromHolidaySet,
} = require("../utils/workerHelpers");

exports.createProject = async (req, res) => {
  try {
    const {
      projectCode,
      projectType,
      projectCategory,
      title,
      clientName,
      startDate,
      endDate,
    } = req.body;
    if (
      !projectCode ||
      !projectType ||
      !projectCategory ||
      !title ||
      !startDate ||
      !endDate
    ) {
      return res
        .status(400)
        .json({ success: false, message: "Missing required fields" });
    }
    const existingProject = await Project.findOne({
      projectCode: projectCode.toUpperCase(),
    });
    if (existingProject) {
      return res
        .status(409)
        .json({ success: false, message: "Project Code already exists" });
    }

    const project = await Project.create({
      projectCode: projectCode.toUpperCase(),
      projectType,
      projectCategory,
      title,
      clientName,
      startDate,
      endDate,
    });

    const estimatedTime = await calculateEstimatedHours(
      project.startDate,
      project.endDate,
    );

    const defaultTask = await Task.create({
      project: project._id,
      title: `${project.title} - Default Task`,
      description: `Default task for ${project.title}`,
      estimatedTime,
      allocatedTime: estimatedTime,
      assignedTo: [],
      isDefault: true,
    });

    await emitToProject(req, project._id, "projectChanged", project);
    emitDashboardUpdate(req);
    return res.status(201).json({
      success: true,
      message: "Project created successfully",
      project,
      defaultTask,
    });
  } catch (error) {
    console.error(error);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

exports.getAllProjects = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 5,
      search,
      activeTab,
      createdAt,
      startDate,
      endDate,
      createdFrom,
      createdTo,
      taskSearch,
      taskStatus,
      status,
      liveStatus,
      projectStatus,
      projectType,
      paymentStatus,
    } = req.query;

    const skip = (Number(page) - 1) * Number(limit);
    if (req.user.role === "Manager" && activeTab !== "live") {
      return res.status(200).json({
        success: true,
        activeTab,
        projects: [],
        pagination: {
          totalProjects: 0,
          totalTasks: 0,
          totalPages: 0,
          currentPage: Number(page),
        },
      });
    }

    let query = {};

    if (activeTab === "live") {
      query.deleteStatus = { $ne: "Enable" };
    }

    if (projectType && projectType !== "All") {
      query.projectType = projectType;
    }

    if (projectStatus && projectStatus !== "All") {
      query.status = projectStatus;
    }

    if (activeTab === "live") {
      if (search) {
        query.$or = [
          { projectCode: { $regex: search, $options: "i" } },
          { title: { $regex: search, $options: "i" } },
        ];
      }
    } else {
      if (search) {
        query.$or = [
          { projectCode: { $regex: search, $options: "i" } },
          { title: { $regex: search, $options: "i" } },
          { clientName: { $regex: search, $options: "i" } },
          { status: { $regex: search, $options: "i" } },
          { invoiceNumber: { $regex: search, $options: "i" } },
        ];
      }
    }

    if (activeTab === "live" && createdAt) {
      const start = new Date(createdAt);
      const end = new Date(createdAt);
      end.setHours(23, 59, 59, 999);

      query.createdAt = { $gte: start, $lte: end };
    }

    if (activeTab !== "live" && (createdFrom || createdTo)) {
      if (createdFrom && !createdTo) {
        const start = new Date(createdFrom);
        const end = new Date(createdFrom);
        end.setHours(23, 59, 59, 999);

        query.createdAt = { $gte: start, $lte: end };
      } else if (!createdFrom && createdTo) {
        const start = new Date(createdTo);
        const end = new Date(createdTo);
        end.setHours(23, 59, 59, 999);

        query.createdAt = { $gte: start, $lte: end };
      } else {
        const start = new Date(createdFrom);
        const end = new Date(createdTo);
        end.setHours(23, 59, 59, 999);

        query.createdAt = { $gte: start, $lte: end };
      }
    }

    if (startDate || endDate) {
      if (startDate && endDate) {
        query.startDate = {
          $gte: new Date(startDate),
          $lte: new Date(endDate),
        };
      } else if (startDate) {
        const s = new Date(startDate);
        const e = new Date(startDate);
        e.setHours(23, 59, 59, 999);
        query.startDate = { $gte: s, $lte: e };
      } else if (endDate) {
        const s = new Date(endDate);
        const e = new Date(endDate);
        e.setHours(23, 59, 59, 999);
        query.endDate = { $gte: s, $lte: e };
      }
    }

    if (activeTab !== "live" && paymentStatus && paymentStatus !== "All") {
      query.paymentStatus = paymentStatus;
    }

    const projects = await Project.find(query)
      .sort({ createdAt: -1 })
      .populate("projectType", "name type status")
      .populate({
        path: "tasks",
        match: {
          ...(taskSearch && { title: { $regex: taskSearch, $options: "i" } }),
          ...(status && status !== "All" && { status: status }),
          ...(taskStatus && taskStatus !== "All" && { taskStatus: taskStatus }),
        },

        populate: [
          { path: "assignedTo", populate: { path: "user", select: "name" } },
          { path: "timeLogs" },
          {
            path: "status",
            select: "name type status",
          },
          {
            path: "activeStatus",
            select: "name type status",
          },
          {
            path: "taskStatus",
            select: "name type status",
          },
        ],
      });

    const startDates = projects.map((p) => p.startDate).filter(Boolean);

    const endDates = projects.map((p) => p.endDate).filter(Boolean);

    let holidaySet = new Set();

    if (startDates.length && endDates.length) {
      const minStartDate = new Date(
        Math.min(...startDates.map((d) => new Date(d).getTime())),
      );

      const maxEndDate = new Date(
        Math.max(...endDates.map((d) => new Date(d).getTime())),
      );

      const holidays = await Holiday.find({
        date: {
          $gte: minStartDate,
          $lte: maxEndDate,
        },
      }).select("date");

      holidaySet = new Set(holidays.map((h) => formatDate(h.date)));
    }

    const allocatedTotals = await Task.aggregate([
      {
        $match: {
          project: { $in: projects.map((p) => p._id) },
          isDefault: { $ne: true },
        },
      },
      { $group: { _id: "$project", total: { $sum: "$allocatedTime" } } },
    ]);

    const allocatedByProject = new Map(
      allocatedTotals.map((r) => [String(r._id), r.total]),
    );

    let projectsWithStatus = await Promise.all(
      projects.map(async (project) => {
        const projectData = project.toObject();

        const tasks = await Promise.all(
          (project.tasks || []).map(async (task) => {
            const taskData = task.toObject();

            if (task.isDefault) {
              const totalAllocatedTime =
                allocatedByProject.get(String(project._id)) || 0;

              const projectTime = await getDefaultTaskProjectTime(
                project._id,
                task._id,
              );

              const totalConsumedHours =
                Number(projectTime.totalConsumedHours) || 0;

              // Calculate percentage using project-level totals
              const progressPercent =
                totalAllocatedTime > 0
                  ? +((totalConsumedHours / totalAllocatedTime) * 100).toFixed(
                      1,
                    )
                  : 0;

              return {
                ...taskData,
                allocatedTime: totalAllocatedTime,
                totalConsumedSeconds: projectTime.totalConsumedSeconds,
                totalConsumedHours,
                totalRawConsumedSeconds: projectTime.totalRawConsumedSeconds,
                totalRawConsumedHours: projectTime.totalRawConsumedHours,
                progressPercent,
                isOverBudget: totalConsumedHours > totalAllocatedTime,
                liveStatus: projectTime.liveStatus,
                isProjectTimeSummary: true,
              };
            }

            const totalConsumedSeconds = (task.timeLogs || [])
              .filter((log) => log.logType === "work")
              .reduce(
                (sum, log) => sum + (Number(log.durationSeconds) || 0),
                0,
              );

            const totalConsumedHours = totalConsumedSeconds / 3600;

            const allocatedTime = Number(task.allocatedTime) || 0;

            const progressPercent =
              allocatedTime > 0
                ? +((totalConsumedHours / allocatedTime) * 100).toFixed(1)
                : 0;

            return {
              ...taskData,
              allocatedTime,
              totalConsumedSeconds,
              totalConsumedHours,
              progressPercent,
              isOverBudget: totalConsumedHours > allocatedTime,
              liveStatus: task.liveStatus,
            };
          }),
        );

        return {
          ...projectData,

          workingDays: calculateWorkingDaysFromHolidaySet(
            project.startDate,
            project.endDate,
            holidaySet,
          ),

          tasks,
        };
      }),
    );

    if (liveStatus && liveStatus !== "All") {
      projectsWithStatus = projectsWithStatus.map((project) => ({
        ...project,
        tasks: project.tasks.filter((t) => t.liveStatus === liveStatus),
      }));
    }

    const isTaskFilterApplied =
      (taskSearch && taskSearch.trim() !== "") ||
      (status && status !== "All") ||
      (taskStatus && taskStatus !== "All") ||
      (liveStatus && liveStatus !== "All");

    if (isTaskFilterApplied) {
      projectsWithStatus = projectsWithStatus.filter(
        (project) => project.tasks && project.tasks.length > 0,
      );
    }

    const totalTasksAcrossAllFilteredProjects = projectsWithStatus.reduce(
      (acc, project) =>
        acc + (project.tasks || []).filter((task) => !task.isDefault).length,
      0,
    );

    if (req.user.role === "Manager") {
      projectsWithStatus = projectsWithStatus.map((project) => ({
        ...project,
        clientName: undefined,
      }));
    }

    const totalProjects = projectsWithStatus.length;
    const paginatedProjects = projectsWithStatus.slice(
      skip,
      skip + Number(limit),
    );

    return res.status(200).json({
      success: true,
      activeTab,
      projects: paginatedProjects,
      pagination: {
        totalProjects: totalProjects,
        totalTasks: totalTasksAcrossAllFilteredProjects,
        totalPages: Math.ceil(totalProjects / limit),
        currentPage: Number(page),
      },
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

exports.getEstimate = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: "Project not found" });

    const hours = await calculateEstimatedHours(
      project.startDate,
      project.endDate,
    );

    return res.status(200).json({ success: true, hours });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateProject = async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = { ...req.body };

    if (updateData.projectCode) {
      updateData.projectCode = updateData.projectCode.toUpperCase();
    }

    const project = await Project.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true, runValidators: true },
    );

    if (!project) {
      return res
        .status(404)
        .json({ success: false, message: "Project not found" });
    }

    if (updateData.startDate || updateData.endDate) {
      const estimatedTime = await calculateEstimatedHours(
        project.startDate,
        project.endDate,
      );

      await Task.updateMany(
        { project: project._id },
        {
          $set: {
            estimatedTime,
          },
        },
      );
    }

    await emitToProject(req, project._id, "projectChanged", project);
    emitDashboardUpdate(req);
    return res.status(200).json({
      success: true,
      message: "Project updated successfully",
      project,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res
        .status(400)
        .json({ success: false, message: "Project Code already exists" });
    }
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

exports.updateProjectPayment = async (req, res) => {
  try {
    const {
      invoiceNumber,
      invoiceDate,
      paymentStatus,
      paymentRemark,
      paymentDate,
    } = req.body;

    const project = await Project.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          invoiceNumber,
          invoiceDate,
          paymentStatus,
          paymentRemark,
          paymentDate,
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!project) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    await emitToProject(req, project._id, "projectChanged", project);
    emitDashboardUpdate(req);

    return res.status(200).json({
      success: true,
      message: "Payment details updated successfully",
      project,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

exports.deleteProject = async (req, res) => {
  try {
    const projectId = req.params.id;
    const project = await Project.findById(projectId);

    if (!project) {
      return res
        .status(404)
        .json({ success: false, message: "Project not found" });
    }

    const tasks = await Task.find({ project: projectId }).select("_id");
    const taskIds = tasks.map((task) => task._id);

    if (taskIds.length > 0) {
      await TimeLog.deleteMany({ task: { $in: taskIds } });
    }

    await Task.deleteMany({ project: projectId });
    await Project.deleteOne({ _id: projectId });

    await emitToProject(req, project._id, "projectDeleted", {
      projectId: project._id,
    });
    emitDashboardUpdate(req);
    return res.status(200).json({
      success: true,
      message: "Project and all related tasks/timelogs deleted successfully.",
    });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

exports.getTaskPerformanceReport = async (req, res) => {
  try {
    const { page = 1, limit = 5, search = "" } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const projectQuery = {
      deleteStatus: "Disable",
      status: "Active",
      projectCategory: { $ne: "R&D" },
    };
    if (search) {
      projectQuery.$or = [
        { projectCode: { $regex: search, $options: "i" } },
        { title: { $regex: search, $options: "i" } },
      ];
    }

    const report = await Project.aggregate([
      { $match: projectQuery },
      { $sort: { createdAt: -1 } },
      { $skip: skip },
      { $limit: parseInt(limit) },

      // Resolve projectType name
      {
        $lookup: {
          from: "taskstatuses",
          localField: "projectType",
          foreignField: "_id",
          as: "projectTypeData",
        },
      },
      {
        $addFields: {
          projectTypeName: {
            $arrayElemAt: ["$projectTypeData.name", 0],
          },
        },
      },

      // Get tasks
      {
        $lookup: {
          from: "tasks",
          localField: "_id",
          foreignField: "project",
          as: "taskList",
        },
      },
      {
        $lookup: {
          from: "taskstatuses",
          localField: "taskList.status",
          foreignField: "_id",
          as: "statusData",
        },
      },
      {
        $lookup: {
          from: "taskstatuses",
          localField: "taskList.activeStatus",
          foreignField: "_id",
          as: "activeStatusData",
        },
      },

      // Unwind tasks
      {
        $unwind: {
          path: "$taskList",
          preserveNullAndEmptyArrays: true,
        },
      },

      // Get timelogs per task
      {
        $lookup: {
          from: "timelogs",
          localField: "taskList._id",
          foreignField: "task",
          pipeline: [{ $match: { logType: "work" } }],
          as: "taskLogs",
        },
      },

      // Calculate consumed time per task
      {
        $addFields: {
          "taskList.consumedSeconds": {
            $sum: "$taskLogs.durationSeconds",
          },
        },
      },
      {
        $addFields: {
          "taskList.consumedHours": {
            $divide: ["$taskList.consumedSeconds", 3600],
          },
          "taskList.consumedWholeHours": {
            $floor: {
              $divide: ["$taskList.consumedSeconds", 3600],
            },
          },
          "taskList.consumedMinutes": {
            $floor: {
              $divide: [{ $mod: ["$taskList.consumedSeconds", 3600] }, 60],
            },
          },
        },
      },
      {
        $addFields: {
          "taskList.consumedFormatted": {
            $concat: [
              { $toString: "$taskList.consumedWholeHours" },
              " H ",
              { $toString: "$taskList.consumedMinutes" },
              " M",
            ],
          },
        },
      },

      {
        $addFields: {
          "taskList.status": {
            $arrayElemAt: ["$statusData.name", 0],
          },
          "taskList.activeStatus": {
            $arrayElemAt: ["$activeStatusData.name", 0],
          },
        },
      },

      // Calculate task progress %
      {
        $addFields: {
          "taskList.progressPercent": {
            $cond: [
              { $gt: ["$taskList.allocatedTime", 0] },
              {
                $multiply: [
                  {
                    $divide: [
                      "$taskList.consumedHours",
                      "$taskList.allocatedTime",
                    ],
                  },
                  100,
                ],
              },
              0,
            ],
          },
        },
      },

      // Group back tasks into project
      {
        $group: {
          _id: "$_id",
          projectCode: { $first: "$projectCode" },
          projectType: { $first: "$projectTypeName" },
          title: { $first: "$title" },
          endDate: { $first: "$endDate" },
          createdAt: { $first: "$createdAt" },
          taskList: { $push: "$taskList" },
        },
      },

      // Project-level totals
      {
        $addFields: {
          totalConsumedSeconds: {
            $sum: "$taskList.consumedSeconds",
          },
          totalBudget: {
            $sum: "$taskList.allocatedTime",
          },
        },
      },
      {
        $addFields: {
          // Keep decimal hours for accurate progress calculations
          totalConsumed: {
            $divide: ["$totalConsumedSeconds", 3600],
          },

          totalConsumedWholeHours: {
            $floor: {
              $divide: ["$totalConsumedSeconds", 3600],
            },
          },

          totalConsumedMinutes: {
            $floor: {
              $divide: [{ $mod: ["$totalConsumedSeconds", 3600] }, 60],
            },
          },
        },
      },
      {
        $addFields: {
          totalConsumedFormatted: {
            $concat: [
              { $toString: "$totalConsumedWholeHours" },
              " H ",
              { $toString: "$totalConsumedMinutes" },
              " M",
            ],
          },
        },
      },

      // Project progress %
      {
        $addFields: {
          progressPercent: {
            $cond: [
              { $gt: ["$totalBudget", 0] },
              {
                $multiply: [
                  { $divide: ["$totalConsumed", "$totalBudget"] },
                  100,
                ],
              },
              0,
            ],
          },
        },
      },
      {
        $sort: {
          createdAt: -1,
          _id: -1,
        },
      },
    ]);
    const totalProjects = await Project.countDocuments(projectQuery);

    res.json({
      projects: report,
      pagination: {
        totalProjects,
        totalPages: Math.ceil(totalProjects / limit),
        currentPage: Number(page),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.getProjectCalendarStacks = async (req, res) => {
  try {
    const { search } = req.query;

    const projectStacks = await Project.aggregate([
      {
        $match: {
          deleteStatus: "Disable",
          status: "Active",
          projectCategory: { $ne: "R&D" },

          ...(search && {
            $or: [
              { projectCode: { $regex: search, $options: "i" } },
              { title: { $regex: search, $options: "i" } },
            ],
          }),
        },
      },

      // ✅ get tasks
      {
        $lookup: {
          from: "tasks",
          localField: "_id",
          foreignField: "project",
          as: "taskList",
        },
      },
      {
        $lookup: {
          from: "timelogs",
          localField: "taskList._id",
          foreignField: "task",
          as: "timeLogs",
        },
      },

      {
        $project: {
          id: { $toString: "$_id" },
          title: "$title",
          start: { $dateToString: { format: "%Y-%m-%d", date: "$startDate" } },
          end: { $dateToString: { format: "%Y-%m-%d", date: "$endDate" } },

          extendedProps: {
            projectCode: "$projectCode",
            projectCategory: "$projectCategory",
            tasks: {
              $map: {
                input: "$taskList",
                as: "task",
                in: {
                  _id: "$$task._id",
                  title: "$$task.title",

                  liveStatus: {
                    $let: {
                      vars: {
                        taskLogs: {
                          $filter: {
                            input: "$timeLogs",
                            as: "log",
                            cond: { $eq: ["$$log.task", "$$task._id"] },
                          },
                        },
                      },
                      in: {
                        $cond: [
                          // 🔥 IN PROGRESS
                          {
                            $gt: [
                              {
                                $size: {
                                  $filter: {
                                    input: "$$taskLogs",
                                    as: "log",
                                    cond: {
                                      $and: [
                                        { $eq: ["$$log.isRunning", true] },
                                        { $eq: ["$$log.logType", "work"] },
                                      ],
                                    },
                                  },
                                },
                              },
                              0,
                            ],
                          },
                          "In progress",

                          // 🔥 STARTED
                          {
                            $cond: [
                              {
                                $gt: [
                                  {
                                    $size: {
                                      $filter: {
                                        input: "$$taskLogs",
                                        as: "log",
                                        cond: {
                                          $and: [
                                            { $eq: ["$$log.logType", "work"] },
                                            {
                                              $gt: ["$$log.durationSeconds", 0],
                                            },
                                          ],
                                        },
                                      },
                                    },
                                  },
                                  0,
                                ],
                              },
                              "Started",

                              // 🔥 TO BE STARTED
                              "To be started",
                            ],
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },

            taskCount: { $size: "$taskList" },
          },
        },
      },
    ]);

    res.status(200).json(projectStacks);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
