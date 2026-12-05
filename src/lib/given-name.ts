// Picks a person's given (first) name for greetings, never their surname.
//
// In Uganda names are often written surname first ("Kibirige Joachim Elijah" is Joachim,
// "Nabagereka Damalie" is Damalie), so the first word is not safe. A word that is a common
// given name (English, Christian or Muslim) is used; otherwise no name at all.

const GIVEN_NAMES = new Set(
  `
aaron abdallah abdul abdullah abel abigail abraham ada adam adeline adrian agatha agnes ahmad ahmed aida aisha alan albert alex alexander alexandra alfred ali alice alison allan allen amanda amina amos amy andrea andrew angela angella anita ann anna annah anne annet annette anthony antonia april arnold arthur asha asia assumpta augustine austin
barbara barnabas bashir beatrice ben benedict benjamin benson bernard beth bethany betty beverly bob bonface boniface brenda brian bridget brighton bruce bryan
caleb calvin carol caroline catherine cathy cecilia charity charles charlotte cheryl chris christian christine christopher clare claire clara collins conrad constance cornelius cynthia
dan daniel danielle daphne darius david davis deborah denis dennis derrick diana dickson dominic doreen doris dorothy douglas
eddie edgar edith edmund edna edward edwin eleanor eli elias elijah elisha eliza elizabeth ellen elvis emily emma emmanuel eric erica ernest esther eunice eva evans eve evelyn ezekiel ezra
faith fatima fatuma felix fiona florence frances francis frank franklin fred freda frederick
gabriel gad gerald geoffrey george gertrude gideon gilbert gloria godfrey godwin grace gregory
hadija hadijah hamid hannah harriet harry hassan hellen helen henry herbert hilda hope howard hussein
ian ibrahim immaculate irene isaac isaiah ismail ivan ivy
jacob jacqueline jaiden james jamie jane janet jared jason jean jemimah jennifer jeremiah jeremy jerome jesca jessica jim joachim joan joanne joel john johnson jonah jonathan jordan joseph josephine joshua joy joyce juda judah jude judith julia julian juliet julius justin justine
karen kate katherine kathleen keith kelvin ken kenneth kevin
lambert lawrence leah lena leo leonard lillian lilian linda lisa lois loyce lucy luke lydia
mable mabel magdalene maggie margaret maria mariam marion mark martha martin mary mathias matthew maureen maurice max maxwell melvin mercy michael micheal michelle milly miriam mohammed mohamed moses muhammad musa
nancy naomi nathan nathaniel neema nelson nicholas nicole noah noel nora norah
obed olive oliver olivia oscar owen
pamela patience patrick patricia patrico paul paula peace peter philip phillip phiona phoebe precious priscilla prossy
rachel ramadhan raphael ray raymond rebecca regina richard rita robert robinah robina rodney roland ronald ronnie rose rosemary ruth ryan
salim sam samantha samson samuel sandra sarah sarah saul scholastica sean shafiq shakira shamim sharifa sharon sheila shem shiphrah shirley silas simon solomon sophia sophie stella stephen steven susan swaibu sylvia
teddy teresa theresa thomas timothy titus tom tonny tony tracy trevor
valentine vanessa vera veronica victor victoria vincent violet vivian
walter wilberforce william willy winnie winfred winfrey
yahaya yasin yusuf yvonne
zachary zainab zakaria zawadi zubair
damalie nathan shem iyan axam ronnie patrico
akram alvin asumini benedicto blair ceaser daniella daphine derick dison divine dovin edmond faridah fredrick geresomu herman husnah isa jenah joromu jotham juliana kassim leone letisha mahomedi maimuna maisha malcolm marvin mildred monica naome naume osborn ostine peninah petras prince rayan reagan reina renita robinson salome shakirah shalom shamusah shanon shedrick shifrah shirah sonia syrus travis trever truth vicent
`
    .split(/\s+/)
    .filter(Boolean)
)

export function givenName(fullName: string | null | undefined): string | null {
  const parts = String(fullName || '')
    .trim()
    .split(/\s+/)
    .filter((part) => part.length >= 2)
  const match = parts.find((part) => GIVEN_NAMES.has(part.toLowerCase().replace(/[^a-z]/g, '')))
  if (!match) return null
  return match.charAt(0).toUpperCase() + match.slice(1).toLowerCase()
}

/** For checking coverage in the database. */
export const GIVEN_NAME_LIST = GIVEN_NAMES
