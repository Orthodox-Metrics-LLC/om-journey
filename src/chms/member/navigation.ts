export const memberSections = [
  {key:'home', path:'/my-parish', label:'Home', title:'My parish', icon:'home'},
  {key:'events', path:'/my-parish/events', label:'Events', title:'Calendar & events', icon:'calendar'},
  {key:'serve', path:'/my-parish/serve', label:'Serve', title:'Serve & volunteer', icon:'ministries'},
  {key:'family', path:'/my-parish/family', label:'Family', title:'My family', icon:'family'},
  {key:'requests', path:'/my-parish/requests', label:'Requests', title:'Requests & contacts', icon:'forms'},
  {key:'giving', path:'/my-parish/giving', label:'Giving', title:'My giving', icon:'giving'},
  {key:'inbox', path:'/my-parish/inbox', label:'Inbox', title:'Parish inbox', icon:'message'},
] as const

export const memberSection = (path: string) => {
  const route = path.split('/')[2] ?? ''
  if (route === 'inbox') return 'inbox'
  if (/giving|statement/.test(route)) return 'giving'
  if (/family|profile|preferences/.test(route)) return 'family'
  if (/event|calendar/.test(route)) return 'events'
  if (/serve|ministr|assignment|volunteer/.test(route)) return 'serve'
  if (/request|contact/.test(route)) return 'requests'
  return 'home'
}

type Item = {path:string;label:string;icon:string}

export const memberFundsResource = {path:'/stewardship/funds',label:'Funds & pledges',icon:'giving'} as const

// Personal destinations use the same sections as the family header. The
// secondary list keeps the broader parish tools within their own permissions.
export function memberNavigation(permitted:Item[]) {
  const paths = new Set(permitted.map(row => row.path))
  const labels = {
    home:'My parish', events:'My plans', serve:'Serve & volunteer', family:'My family',
    requests:'My requests', giving:'My giving', inbox:'My inbox',
  }
  const personal:Item[] = paths.has('/my-parish') ? memberSections.map(item => ({
    path:item.key === 'home' ? '/parish' : item.path, label:labels[item.key], icon:item.icon,
  })) : []
  const parish:Item[] = [
    {path:'/people',label:'Parish directory',icon:'people'},
    {path:'/events',label:'Browse events',icon:'calendar'},
    {path:'/orthodox/references',label:'Shared records',icon:'book'},
    {path:'/orthodox/calendar',label:'Church dates',icon:'cross'},
    {path:'/ministries',label:'All ministries',icon:'ministries'},
    {path:'/forms',label:'Published forms',icon:'forms'},
    memberFundsResource,
    {path:'/communications/preferences',label:'Message preferences',icon:'message'},
    {path:'/connections',label:'Connected services',icon:'connect'},
  ].filter(item => paths.has('/'+item.path.split('/')[1]) && (item.path !== '/forms' || paths.has('/my-parish')))
    .map(item => item.path === '/forms' ? {...item, path:'/my-parish/requests/forms'} : item)
  return { personal, parish }
}

export function currentMemberDestination(path:string) {
  if (path === '/my-parish/requests/forms' || path === '/forms') return '/my-parish/requests/forms'
  if (path.startsWith('/forms/')) return '/my-parish/requests'
  if (path === '/my-parish' || path.startsWith('/my-parish/')) {
    const key = memberSection(path)
    return key === 'home' ? '/parish' : memberSections.find(item => item.key === key)?.path
  }
  if (path.startsWith('/orthodox/references')) return '/orthodox/references'
  if (path.startsWith('/orthodox/calendar') || path.startsWith('/orthodox/settings') || path.startsWith('/orthodox/council')) return '/orthodox/calendar'
  if (path.startsWith('/orthodox')) return '/my-parish/requests'
  if (path.startsWith(memberFundsResource.path)) return memberFundsResource.path
  if (path.startsWith('/stewardship')) return '/my-parish/giving'
  if (path.startsWith('/communications/preferences')) return '/communications/preferences'
  if (path.startsWith('/communications')) return '/my-parish/inbox'
  return '/' + path.split('/')[1]
}
