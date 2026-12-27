export async function startSimulator(append: () => Promise<void>) {
  await append()
  let pending: Promise<void> | undefined
  const timer = setInterval(() => {
    if (pending) return
    pending = append().catch(error => console.error('Demo delivery could not be stored', error))
      .finally(() => { pending = undefined })
  }, 1000)
  return async () => { clearInterval(timer); await pending }
}
