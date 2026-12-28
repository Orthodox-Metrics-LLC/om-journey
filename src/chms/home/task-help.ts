import { can, type ChmsContext } from '../core'
import { familySearch } from '../family/welcome'
import { canPrepareWeek, weekPath } from '../communications/week'
import { isOffice } from './day'

// Only interpret explicit questions. A person or event with similar words
// remains searchable by its full, unmodified title.
export function questionText(value:string) {
  const match = familySearch(value).replace(/[.?!…]+$/u,'').trim()
    .match(/^(?:how (?:do|can) i|where (?:can i|do i|is|are)|i (?:want|need)(?: to)?|help me)(?: (.*))?$/)
  return match ? match[1] ?? '' : undefined
}

// Looking for a request already made is different from starting one.
export function trackingRequest(query:string) {
  const phrase = familySearch(query)
  return /\b(?:requests?|certificates?)\b/.test(phrase) &&
    (/^where (?:is|are)\b/.test(phrase) || /\b(?:track|status|pending|submitted|existing|withdraw|cancel)\b/.test(phrase) ||
      /\b(?:my|our) (?:service |memorial |certificate )?requests?\b/.test(phrase))
}

type Task = { label:string; group:string; path:string; symbol:string; terms:string }

// Local instructions only. Neither names nor private records are needed to
// help someone find a task. The destination still verifies the current role.
export function taskHelp(context:ChmsContext, text:string, desk?:{id:string;title:string}, tracking=false):Task[] {
  const tasks:Task[] = []
  const add = (capability:string, path:string, symbol:string, label:string, group:string, terms:string) => {
    if (can(context,capability)) tasks.push({path,symbol,label,group,terms})
  }
  if (context.role === 'parishioner') {
    const starting = /^(?:request|submit|start|make|new|schedule|apply)\b/.test(text)
    if (tracking || !starting) add('portal.self','/my-parish/requests','forms','Track a service request',
      'Open Family requests to read a reply or check the status.', 'review progress follow up withdraw submitted existing')
    if (tracking) return tasks
    if (/^(?:my |our )?(?:family|household)$/.test(text) && can(context,'portal.self')) {
      return [{path:'/my-parish/family',symbol:'family',label:'My family',
        group:'Open the profiles in your household.',terms:''}]
    }
    if (/^(?:cancel|withdraw) (?:my |our |a )?(?:clergy |priest )?appointment$/.test(text)) return tasks
    if (/^(?:(?:contact|reach) (?:my |our |the )?(?:priest|clergy)|add (?:my |a )?child)$/.test(text)) {
      add('portal.self','/my-parish/requests/contact','message','Ask the parish office',
        'Send a question for the office to review. Choose what you want to share.', '')
      return tasks.filter(task => task.path === '/my-parish/requests/contact')
    }
    add('portal.self','/my-parish/family','family','Update my details',
      'Choose a family member, then Request a correction.', 'edit change correct address phone number email name profile contact information')
    add('worship.read','/my-parish/requests/service','cross','Request a service',
      'Choose a certificate, memorial or other request for parish review.', 'new start submit baptism wedding schedule appointment priest blessing')
    add('portal.self','/my-parish/family/prayer-card','candle','Print a prayer card',
      'Choose names for the living and departed, then check the card.', 'make prepare create list prayers diptychs')
    add('events.read','/my-parish/events','calendar','Book a family event',
      'Find an event, select the attendees and review their places.', 'registration register tickets sign up waitlist cancel booking')
    add('ministries.read','/my-parish/serve','ministries','Volunteer or arrange cover',
      'Review your duties, reply to an invitation or request a substitute.', 'serve join ministry ministries team help assignments shifts swap replacement')
    add('giving.self','/my-parish/giving','giving','Find a giving receipt',
      'Open a gift in My giving history. Use View statement for the year.', 'annual tax donation payments contributions print download')
    add('worship.read','/orthodox/references','book','Open shared records',
      'Choose a reference shared with your household to ask the office about it.', 'om baptism marriage register certificates')
    add('portal.self','/my-parish/requests/contact','message','Ask the parish office',
      'Ask about a grave location or another parish matter. The form opens blank.', 'where contact om cemetery burial plot buried someone person question message')
    add('communications.read','/communications/preferences','message','Change message preferences',
      'Choose which parish updates to receive and review your choices.', 'email text unsubscribe opt out notifications')
  } else {
    add('people.manage','/people/welcome','family','Welcome a new family',
      'Check for existing profiles before adding a household.', 'create register add visitor parishioner person member')
    if (/^(?:book|register) (?:a |one )?family (?:at|for) (?:an? |the )?event$/.test(text) || /^book (?:a |one )?family$/.test(text)) {
      add('events.manage','/events','calendar','Register a family for an event',
        'Choose an event, then select the people attending.', '')
      return tasks.filter(task => task.path === '/events')
    }
    const familyDesk = /\bfamily\b/.test(text) && /\b(?:check|checkin|arrivals)\b/.test(text)
    const checkIn = 'guest arrivals attendance checkin visitor walk in check' + (familyDesk ? ' family' : '')
    if (desk) add('events.manage','/events/'+desk.id+'/check-in','calendar',familyDesk ? 'Check in a family' : 'Check in a walk-in',
      familyDesk ? 'Find their booking for ' + desk.title + ' and confirm who is present.' :
        'Select Register walk-in for ' + desk.title + '.',checkIn)
    if (isOffice(context)) {
      const visits = /\b(?:visit|visits)\b/.test(text) && /\b(?:print|sheet|prepare)\b/.test(text)
      add('people.read','/remembrance','candle',visits ? 'Prepare a visit sheet' : 'Find a grave',
        visits ? 'Select people for a cemetery visit. Preview the sheet before printing.' :
          'Choose a departed person and check the confirmed OM Cemetery location.', 'burial plot visit sheet map section buried someone on' + (visits ? ' print' : ''))
      const requests = 'parish office pending submitted request replies'
      add('worship.read','/orthodox','cross','Review service requests',
        'Read the family reply and check the next step for a memorial, certificate or other service.', requests + ' baptism marriage clergy')
      add('forms.manage','/forms','forms','Review forms and requests',
        'Open a form submission or office question to read the latest family reply.', requests + ' contact inquiry inquiries questions from members')
    }
    if (context.role === 'priest') add('worship.clergy','/orthodox/references','book','Review OM Records links',
      'Check the person before using Link a reference, sharing a link or revoking it.',
      'revoke register sacramental sharing manage audit link record share baptism marriage')
    if (context.role === 'priest' && /^(?:(?:print|review|prepare) )?(?:the |a )?(?:sunday )?prayer (?:names|sheet|list)$/.test(text)) {
      return [{path:'/parish/sunday',symbol:'candle',label:'Review prayer names',group:'Open a Sunday with a confirmed memorial. Check the names before printing.',terms:''}]
    }
    const sunday = can(context,'ministries.manage') ? 'your team’s coverage' :
      isOffice(context) ? 'confirmed services' : 'your own duties'
    add('portal.self','/parish/sunday','calendar','Prepare for Sunday',
      'Check the schedule and ' + sunday + ' before printing the service plan.', 'print duties weekend')
    if (canPrepareWeek(context)) add('communications.manage',weekPath(),'message','Prepare the bulletin',
      'Check the week’s public events and preview the handout.', 'create print publish weekly')
    add('ministries.manage','/ministries','ministries','Find volunteer cover',
      'Open the ministry and review assignments before inviting a substitute.', 'schedule replacement shifts team vacancies')
    add('giving.manage','/stewardship/deposits','giving','Reconcile a deposit',
      'Choose a batch and compare the counted offering with recorded gifts.', 'donations money cash checks contributions')
    add(can(context,'finance.read') ? 'finance.read' : 'finance.summary','/stewardship/finance','giving','Review parish finances',
      'Open the council report and check the month before printing.', 'summary print totals')
    if (!desk && can(context,'events.manage')) add('events.manage','/events','calendar','Find an event',
      'Pick a day to see the schedule or open an active check-in desk.', 'calendar venue room time ' + checkIn)
    else add('events.read','/events','calendar','Find an event',
      'Pick a day or search for a title to see the room and time.', 'calendar venue schedule')
    add('portal.self','/my-parish/serve','ministries','See my assignments',
      'Open a duty to review your service time and reply.', 'volunteer serve upcoming invitation')
  }
  const words = (phrase:string) => familySearch(phrase).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const query = words(text).filter(word => !['a','an','the','for','of','my','our','i','to','can','find','get','see','view','open'].includes(word))
  return tasks.filter(item => {
    const choices = words([item.label,item.terms,item.group].join(' '))
    return query.every((word,index) => choices.some(choice =>
      word === choice || word === choice+'s' || (index === query.length-1 && choice.startsWith(word))))
  })
}
