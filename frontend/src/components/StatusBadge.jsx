import { STATUS_LABELS } from '../utils/constants.js';

const STYLES = {
  PLACED: 'bg-blue-50 text-blue-700 border-blue-200',
  ACCEPTED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  PREPARING: 'bg-amber-50 text-amber-800 border-amber-200',
  OUT_FOR_DELIVERY: 'bg-orange-50 text-orange-700 border-orange-200',
  DELIVERED: 'bg-green-50 text-green-700 border-green-200',
  CANCELLED: 'bg-red-50 text-red-700 border-red-200',
};

export default function StatusBadge({ status }) {
  const style = STYLES[status] || 'bg-gray-50 text-gray-700 border-gray-200';
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${style}`}>
      {STATUS_LABELS[status] || status}
    </span>
  );
}
