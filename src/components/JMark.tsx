export function JMark({ size = 36 }: { size?: number }) {
  return (
    <img
      src="/icon.svg"
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-[28%] shadow-lg shadow-lavender-500/10"
    />
  );
}
