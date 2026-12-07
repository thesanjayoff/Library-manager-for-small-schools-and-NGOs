import { useTranslation } from 'react-i18next';

const STEPS_EN = [
  { title: '1. Add a book', body: 'Go to Catalogue → Add a book. Scan the ISBN barcode with your camera, or type it in. If it’s found online, details fill in automatically — just check them and save. No ISBN? Fill in the title and author by hand.' },
  { title: '2. Add a member', body: 'Go to Members → Add a member. Give them a name, class, and a barcode (you can print cards later from Labels & Cards).' },
  { title: '3. Lend a book', body: 'Go to Lend / Return. Scan the member’s card, then scan the book. Done — it checks the rules for you automatically.' },
  { title: '4. Return a book', body: 'Go to Lend / Return and scan the book’s barcode again. You don’t need to scan the member card to return it.' },
  { title: '5. Find a book’s shelf', body: 'Open the book in Catalogue — the shelf location is shown right there, along with which copies are available.' },
];

const STEPS_TA = [
  { title: '1. புத்தகம் சேர்', body: 'நூல் பட்டியல் → புத்தகம் சேர்-க்குச் செல்லவும். கேமரா மூலம் ஐ.எஸ்.பி.என் பார்கோடை ஸ்கேன் செய்யவும் அல்லது தட்டச்சு செய்யவும். ஆன்லைனில் கண்டுபிடிக்கப்பட்டால் விவரங்கள் தானாக நிரப்பப்படும்.' },
  { title: '2. உறுப்பினர் சேர்', body: 'உறுப்பினர்கள் → உறுப்பினர் சேர்-க்குச் செல்லவும். பெயர், வகுப்பு, பார்கோடு கொடுக்கவும்.' },
  { title: '3. புத்தகம் கொடு', body: 'கொடு / திருப்பு-க்குச் செல்லவும். உறுப்பினர் அட்டையை ஸ்கேன் செய்யவும், பிறகு புத்தகத்தை ஸ்கேன் செய்யவும்.' },
  { title: '4. புத்தகம் திருப்பு', body: 'கொடு / திருப்பு-க்குச் சென்று புத்தகத்தின் பார்கோடை மீண்டும் ஸ்கேன் செய்யவும்.' },
  { title: '5. புத்தகத்தின் இடத்தைக் கண்டுபிடி', body: 'நூல் பட்டியலில் புத்தகத்தைத் திறக்கவும் — அலமாரி இடம் அங்கே காட்டப்படும்.' },
];

export function HelpPage() {
  const { t, i18n } = useTranslation();
  const steps = i18n.language === 'ta' ? STEPS_TA : STEPS_EN;

  return (
    <div className="stack">
      <h1>{t('nav.help')}</h1>
      <p>{i18n.language === 'ta' ? 'புதிய தன்னார்வலர்களுக்கான 5 நிமிட வழிகாட்டி:' : 'A 5-minute guide for a new volunteer:'}</p>
      <div className="stack">
        {steps.map((s) => (
          <div key={s.title} className="card">
            <h2>{s.title}</h2>
            <p>{s.body}</p>
          </div>
        ))}
      </div>
      <div className="card">
        <h2>{i18n.language === 'ta' ? 'மேலும் உதவி' : 'More help'}</h2>
        <p>
          {i18n.language === 'ta'
            ? 'ஒவ்வொரு பக்கத்திலும் மேல் வலதுபுறத்தில் உள்ள பொத்தானை அழுத்தி ஆங்கிலம்/தமிழ் மொழியை மாற்றலாம். பிரச்சனை இருந்தால், அமைப்புகள் → பணியாளர் கணக்குகள்-ல் உங்கள் நிர்வாகியைத் தொடர்பு கொள்ளவும்.'
            : 'Switch between English and Tamil any time using the button in the top-right corner. If something goes wrong, check Settings → Staff accounts, or ask your library coordinator.'}
        </p>
      </div>
    </div>
  );
}
