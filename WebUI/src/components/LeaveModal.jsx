import React, { useState, useEffect } from "react";
import { HiOutlineShieldCheck, HiOutlineDocumentText, HiOutlineCalendarDays, HiOutlineChatBubbleLeftRight } from "react-icons/hi2";
import { toast } from 'react-hot-toast';
import CommonModal, { InputGroup } from "./CommonModal";

// Import mutations directly into the modal
import { useApplyLeaveMutation, useGetLeaveBalancesQuery, useGetLeaveDaysPreviewQuery, useUpdateLeaveMutation } from '../services/leaveApi';
import CustomDropdown from "./CustomDropdown";

const LeaveModal = ({ isOpen, onClose, initialData }) => {
  const [formData, setFormData] = useState({
    type: "Sick Leave",
    startDate: "",
    endDate: "",
    reason: "",
    resumeDate: "",
    isHalfDay: false,
    halfDaySession: "First Half",
  });

  const [applyLeave, { isLoading: isApplying }] = useApplyLeaveMutation();
  const [updateLeave, { isLoading: isUpdating }] = useUpdateLeaveMutation();
  // When admin edits someone else's leave, show THAT employee's balance
  const targetUserId =
    initialData?.user?._id ||
    (typeof initialData?.user === "string" ? initialData.user : undefined);

  const { data: balances, isFetching: isBalanceLoading } =
    useGetLeaveBalancesQuery(targetUserId, {
      skip: !isOpen,
      refetchOnMountOrArgChange: true,
    });

  const selectedBalance = balances?.[formData.type];
  const datesValid =
    !!formData.startDate &&
    !!formData.endDate &&
    formData.endDate >= formData.startDate;

  const { data: daysPreview, isFetching: isDaysLoading } =
    useGetLeaveDaysPreviewQuery(
      {
        startDate: formData.startDate,
        endDate: formData.endDate,
        isHalfDay: formData.isHalfDay,
      },
      {
        skip: !isOpen || !datesValid,
        refetchOnMountOrArgChange: true,
      },
    );

  const requestedDays = datesValid ? (daysPreview?.days ?? 0) : 0;

  const remainingAfterRequest =
    selectedBalance && !selectedBalance.unlimited
      ? selectedBalance.remaining - requestedDays
      : null;

  useEffect(() => {
    if (initialData && isOpen) {
      setFormData({
        type: initialData.type || "Sick Leave",
        startDate: initialData.startDate ? new Date(initialData.startDate).toISOString().split("T")[0] : "",
        endDate: initialData.endDate ? new Date(initialData.endDate).toISOString().split("T")[0] : "",
        resumeDate: initialData.resumeDate
          ? new Date(initialData.resumeDate).toISOString().split("T")[0]
          : "",
        reason: initialData.reason || "",
        isHalfDay: !!initialData.isHalfDay,
        halfDaySession: initialData.halfDaySession || "First Half",
      });
    } else if (isOpen) {
      setFormData({
        type: "Sick Leave", startDate: "", endDate: "", resumeDate: "",
        reason: "", isHalfDay: false, halfDaySession: "First Half",
      });
    }
  }, [initialData, isOpen]);

  const handleChange = (e) => {
    const { name, value } = e.target;

    setFormData((prev) => ({
      ...prev,
      [name]: value,
      // half day: end date always follows start date
      ...(name === "startDate" && prev.isHalfDay
        ? { endDate: value, resumeDate: "" }
        : {}),
      ...(name === "endDate" ? { resumeDate: "" } : {}),
    }));
  };

  const handleHalfDayToggle = (checked) => {
    setFormData((prev) => ({
      ...prev,
      isHalfDay: checked,
      halfDaySession: "First Half",
      endDate: checked ? prev.startDate : prev.endDate,
      resumeDate: "",
    }));
  };

  const handleSubmit = async () => {
    if (!formData.reason) {
      toast.error("Leave reason is required");
      return;
    }

    if (isDaysLoading) {
      toast.error("Calculating leave days, please try again");
      return;
    }

    if (formData.isHalfDay && !formData.startDate) {
      toast.error("Select the half day date");
      return;
    }

    if (
      selectedBalance &&
      !selectedBalance.unlimited &&
      selectedBalance.remaining <= 0
    ) {
      toast.error(`No ${formData.type} balance available`);
      return;
    }

    if (
      selectedBalance &&
      !selectedBalance.unlimited &&
      requestedDays > selectedBalance.remaining
    ) {
      toast.error(`Not enough ${formData.type} balance for these dates`);
      return;
    }

    const loadingToast = toast.loading(initialData ? "Updating registry..." : "Filing application...");

    try {

      const payload = {
        ...formData,
        halfDaySession: formData.isHalfDay ? formData.halfDaySession : undefined,
      };

      if (initialData) {
        await updateLeave({ id: initialData._id, ...payload }).unwrap();
        toast.success("Leave request updated", { id: loadingToast });
      } else {
        await applyLeave(payload).unwrap();
        toast.success("Application successfully filed", { id: loadingToast });
      }
      onClose();
    } catch (err) {
      toast.error(err?.data?.message || "Transmission error", { id: loadingToast });
    }
  };

  return (
    <CommonModal
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? "Update Request" : "Create New Request"}
      maxWidth="max-w-md"
      onSubmit={handleSubmit}
      isLoading={isApplying || isUpdating}
      submitText={initialData ? "Update" : "Create"}
    >
      <form
        onSubmit={(e) => e.preventDefault()}
        className="space-y-4"
      >
        <InputGroup label="Request Category *">
          <HiOutlineDocumentText className="input-icon" />
          <CustomDropdown
            value={formData.type}
            onChange={(val) =>
              setFormData({ ...formData, type: val })
            }
            options={[
              "Earned Leave",
              "Sick Leave",
              "Casual Leave",
              "Maternity Leave",
              "Bereavement Leave",
              "Paternity Leave",
              "Compensatory Off",
              "LOP"
            ]}
            className="w-full"
            buttonClass="form-input text-xs font-bold pl-10"
          />
        </InputGroup>

        <div className="px-4 py-3 rounded-2xl bg-orange-50 border border-orange-100">
          {isBalanceLoading || !selectedBalance ? (
            <p className="text-[10px] font-black uppercase tracking-widest text-orange-400">
              Checking balance...
            </p>
          ) : selectedBalance.unlimited ? (
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-600">
              {formData.type}: no balance limit
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                  Current {formData.type} balance
                </p>
                <p className="text-sm font-black tabular-nums text-orange-500">
                  {selectedBalance.remaining} days
                </p>
              </div>

              {datesValid && (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">
                      Requested days (excl. weekends & holidays)
                    </span>
                    <span className="font-bold text-slate-700">
                      {isDaysLoading ? "..." : requestedDays}
                    </span>
                  </div>

                  {!isDaysLoading && requestedDays === 0 && (
                    <p className="text-xs font-semibold text-slate-500">
                      Selected dates fall on a weekend or holiday, so no leave is deducted.
                    </p>
                  )}

                  <div className="flex items-center justify-between border-t border-orange-200 pt-2">
                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-600">
                      Balance after request
                    </span>
                    <span
                      className={`text-xl font-black tabular-nums ${!isDaysLoading && remainingAfterRequest < 0
                          ? "text-rose-500"
                          : "text-orange-600"
                        }`}
                    >
                      {isDaysLoading ? "..." : `${remainingAfterRequest} days`}
                    </span>
                  </div>

                  {!isDaysLoading && remainingAfterRequest < 0 && (
                    <p className="text-xs font-semibold text-rose-600">
                      This request exceeds your available balance.
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-2xl bg-slate-50 border border-slate-100">
          <label className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={formData.isHalfDay}
              onChange={(e) => handleHalfDayToggle(e.target.checked)}
              className="accent-orange-500 w-4 h-4 cursor-pointer"
              title="Click to mark this leave as a half day."
            />
            Half Day
          </label>

          {formData.isHalfDay && (
            <CustomDropdown
              value={formData.halfDaySession}
              onChange={(val) => setFormData({ ...formData, halfDaySession: val })}
              options={["First Half", "Second Half"]}
              className="min-w-[140px]"
              buttonClass="shadow-sm bg-white px-4 py-2 text-[10px] font-black uppercase tracking-widest rounded-xl text-slate-700 border border-slate-100"
            />
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <InputGroup label="Start Date *">
            <HiOutlineCalendarDays className="input-icon" />
            <input
              type="date"
              name="startDate"
              value={formData.startDate}
              onChange={handleChange}
              required
              className="form-input tabular-nums"
            />
          </InputGroup>

          <InputGroup label="End Date *">
            <HiOutlineCalendarDays className="input-icon" />
            <input
              type="date"
              name="endDate"
              min={formData.startDate}
              value={formData.endDate}
              onChange={handleChange}
              disabled={formData.isHalfDay}
              required
              className="form-input tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </InputGroup>
        </div>

        <InputGroup label="Resume Date *">
          <HiOutlineCalendarDays className="input-icon" />
          <input
            type="date"
            name="resumeDate"
            value={formData.resumeDate}
            min={
              formData.endDate
                ? (() => {
                  const date = new Date(`${formData.endDate}T12:00:00`);
                  date.setDate(date.getDate() + 1);
                  return [
                    date.getFullYear(),
                    String(date.getMonth() + 1).padStart(2, "0"),
                    String(date.getDate()).padStart(2, "0"),
                  ].join("-");
                })()
                : formData.startDate
            }
            onChange={handleChange}
            required
            className="form-input tabular-nums"
          />
        </InputGroup>

        <InputGroup label="Leave Reason *">
          <HiOutlineChatBubbleLeftRight className="input-icon !top-6.5 translate-y-0" />
          <textarea
            name="reason"
            value={formData.reason}
            onChange={handleChange}
            rows="4"
            required
            className="form-input !py-4 min-h-[120px] resize-none"
            placeholder="State the reason for this absence..."
          />
        </InputGroup>
      </form>
    </CommonModal>
  );
};

export default LeaveModal;