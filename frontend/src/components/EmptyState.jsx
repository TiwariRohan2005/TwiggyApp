export default function EmptyState({ icon = '🍽️', title, description, action = null }) {
  return (
    <div className="bg-white border border-orange-100 rounded-2xl p-10 text-center shadow-xs">
      <div className="text-4xl mb-3">{icon}</div>
      <h3 className="text-lg font-bold text-gray-900 mb-1">{title}</h3>
      {description && <p className="text-sm text-gray-500 max-w-md mx-auto mb-5">{description}</p>}
      {action}
    </div>
  );
}
