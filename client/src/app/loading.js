/**
 * App Router loading UI.
 *
 * Shown during route-level suspense. Deliberately lightweight (no animation
 * library import) so it paints instantly, and dark so it does not flash
 * white before the themed page takes over.
 */
export default function Loading() {
  return (
    <div
      style={{
        minHeight: "60vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      role="status"
      aria-label="Loading"
    >
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: "50%",
          border: "4px solid rgba(255,193,7,0.2)",
          borderTopColor: "#FFC107",
          animation: "taxi-spin 0.8s linear infinite",
        }}
      />
      <style>{`@keyframes taxi-spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
