import React, { useState, useEffect } from "react";
import { HiOutlineShieldCheck, HiOutlineDocumentText, HiOutlineCalendarDays, HiOutlineChatBubbleLeftRight } from "react-icons/hi2";
import { toast } from 'react-hot-toast';
import CommonModal, { InputGroup } from "./CommonModal";

// Import mutations directly into the modal
import { useApplyLeaveMutation, useGetLeaveBalancesQuery, useUpdateLeaveMutation } from '../services/leaveApi';
import CustomDropdown from "./CustomDropdown";

const LeaveModal = ({ isOpen, onClose, initialData }) => {
  const [formData, setFormData] = useState({
    type: "Sick Leave",
    startDate: "",
    endDate: "",
    reason: "",
    resumeDate: "",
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
      });
    } else if (isOpen) {
      setFormData({
        type: "Sick Leave", startDate: "", endDate: "", resumeDate: "",
        reason: ""
      });
    }
  }, [initialData, isOpen]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async () => {
    if (!formData.reason) {
      toast.error("Leave reason is required");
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

    const loadingToast = toast.loading(initialData ? "Updating registry..." : "Filing application...");

    try {
      if (initialData) {
        await updateLeave({ id: initialData._id, ...formData }).unwrap();
        toast.success("Leave request updated", { id: loadingToast });
      } else {
        await applyLeave(formData).unwrap();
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
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                {formData.type} balance
              </p>
              <div className="flex items-baseline gap-1">
                <span
                  className={`text-2xl font-black tabular-nums ${selectedBalance.remaining <= 0 ? "text-rose-500" : "text-orange-500"
                    }`}
                >
                  {selectedBalance.remaining}
                </span>
                <span className="text-[10px] font-black uppercase text-slate-400">
                  / {selectedBalance.total} days left
                </span>
              </div>
            </div>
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
              required
              className="form-input tabular-nums"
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