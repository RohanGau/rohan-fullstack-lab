export function ErrorMessage({ message, detail }: { message: string; detail?: string }) {
  return (
    <div className="text-center text-red-700 dark:text-red-400 py-12">
      <p>{message}</p>
      {detail && <p className="mt-2 text-sm text-red-600 dark:text-red-300">{detail}</p>}
    </div>
  );
}
