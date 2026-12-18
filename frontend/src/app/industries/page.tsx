import { redirect } from 'next/navigation'

// Старый адрес: раздел переименован из «Отрасли» в «Справочники» (теперь /directories).
export default function Page() {
  redirect('/directories')
}
