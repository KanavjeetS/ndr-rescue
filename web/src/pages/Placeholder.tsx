export function Placeholder({ title, todo }: { title: string; todo: string }) {
  return (
    <main className="page">
      <h1>{title}</h1>
      <p className="status">Not built yet.</p>
      <p>{todo}</p>
      <p><a href="/">Back</a></p>
    </main>
  );
}
