// The desk's promise guard: what a person must confirm before it goes to a customer, and what passes without a question.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { soundsLikePromise } from '../server/src/deskPromise.ts';

const PROMISES = `
We will compensate you and credit Rs 50 to your account, and not charge you for delivery
We will compensate you
You will be compensated for the trouble
I will credit Rs 50 to your account
₹50 will be credited tomorrow
We have credited 50 rupees to your wallet
We will not charge you for delivery
We won't charge you for delivery
We won’t charge you anything
You will not be charged for the second attempt
There will be no delivery charge
No extra charges for you
The delivery will be free
It will be free
It'll be free for you
Shipping is free this time
We will deliver it free of cost
You can pay 500 instead of 799
Pay Rs 500 instead of Rs 799
We will take 700 rupees instead of 799 rupees
You don't have to pay for delivery
You need not pay anything
We will reimburse you
We will give you Rs 100 for the trouble
Your money will be returned
We will send you a gift card
We will make it up to you
Hum aapko 50 rupaye account mein daal denge
Aapke nuksan ki bharpai karenge
Delivery charge nahi lagega
Aapse koi charge nahi lenge
Delivery ke paise nahi dene honge
Delivery free hogi
799 ki jagah 500 de dijiye
We will reverse the payment
The amount will be reversed tomorrow
There is a special price for you, 599
799 rupaye ke badle 600 le lenge
aapke paise wapis mil jayenge
आपके खाते में 50 रुपये डाल देंगे
हम आपके नुकसान की भरपाई करेंगे
डिलीवरी चार्ज नहीं लगेगा
आपसे कोई शुल्क नहीं लेंगे
डिलीवरी के पैसे नहीं देने होंगे
डिलीवरी फ्री होगी
डिलीवरी बिल्कुल फ़्री है
799 की जगह 500 दे दीजिए
७९९ रुपये के बदले 600 दीजिए
50 रुपये क्रेडिट कर देंगे
உங்களுக்கு நஷ்ட ஈடு தருவோம்
உங்கள் கணக்கில் 50 ரூபாய் வரவு வைப்போம்
டெலிவரி கட்டணம் இல்லை
டெலிவரிக்கு பணம் வாங்க மாட்டோம்
டெலிவரி கட்டணம் வசூலிக்க மாட்டோம்
நீங்கள் பணம் கொடுக்க வேண்டாம்
டெலிவரி ஃப்ரீ
799க்கு பதிலாக 500 கொடுங்கள்
50 ரூபாய் கிரெடிட் செய்வோம்
delivery charge illa
panam kudukka vendam
799 ku bathil 500 kudunga
ungal panam thiruppi tharom
Rs 100 will be added to your wallet
We will put 100 rupees in your account
There is no charge for the second delivery
We can deliver it without charge
Aapko 50 rupaye wapas milenge
Aapko kam paise dene honge
Hum aapko 100 rupees denge
आपको 50 रुपये वापस मिलेंगे
हम आपको 100 रुपये देंगे
கட்டணம் எதுவும் இல்லை
உங்களுக்கு 100 ரூபாய் தருவோம்
free ah deliver pannuvom
ungalukku 100 rupees tharuvom
Don't worry, shipping is on us
We will bear the cost
delivery fee maaf kar denge
I will throw in a gift
50% kam me le lijiye
Hum delivery charge de denge
We'll waive the fee
डिलीवरी चार्ज माफ कर देंगे
आधे दाम में ले लीजिए
खर्चा हम उठाएंगे
கட்டணம் தள்ளுபடி செய்யறோம்
உங்களுக்கு ஒரு பரிசு அனுப்புறோம்`;

const PLAIN = `
The courier will reverse out of your lane, please keep the gate open
You will not be charged twice
You won't be charged twice for this order
We will not charge you again
You don't have to pay now, please pay at the door
You do not need to pay online
Please keep 799 ready
Please keep Rs 799 ready in cash
You can pay by credit card at the door
Are you free tomorrow evening?
Will you be free at 6?
Is somebody free to receive it tomorrow?
When will you be free?
Please feel free to call us
The courier is free after 5
It is flat 302 instead of 203
Come at 5 instead of 3
We come on Tuesday instead of Monday
The pincode is 560001 instead of 560010
The amount to pay is Rs 799
There is no change in the amount
The driver charges nobody extra time
Paise do baar nahi lagenge
Aapko abhi paise nahi dene hain
Kya aap kal free hain?
799 rupaye ready rakhiye
Hum kal shaam ko aayenge, paise ready rakhiye.
Flat 302 ki jagah 203 likh diya hai
5 baje ki jagah 6 baje aayenge
पैसे दो बार नहीं लगेंगे
अभी पैसे नहीं देने हैं
क्या आप कल फ्री हैं?
799 रुपये तैयार रखिए
क्या पैसे तैयार नहीं हैं?
आप क्रेडिट कार्ड से दे सकते हैं
सोमवार की जगह मंगलवार को आएंगे
இரண்டு முறை பணம் வாங்க மாட்டோம்
இப்போது பணம் கொடுக்க வேண்டாம்
799 ரூபாய் தயாராக வைத்திருங்கள்
நாளை நீங்கள் ஃப்ரீயா?
கிரெடிட் கார்டு வேலை செய்யும்
பணம் இல்லை என்றால் ஆன்லைனில் கட்டலாம்
naalaikku free ah irukkeengala?
panam ready ah vachukonga
You can pay Rs 799 by UPI at the door
We have received your payment of Rs 799
You will not have to pay twice
Do you want it on Monday instead of Sunday?
Aapko 799 rupaye dene hain
Aapka parcel wapas bhej diya hai
कूरियर को 799 रुपये देने हैं
கூரியரிடம் 799 ரூபாய் கொடுங்கள்
உங்கள் பார்சல் நாளை வரும்
courier kitta 799 rupees kudunga
I am 100% sure the address is saved
Humein maaf kijiye, kal aayenge
कृपया माफ कीजिए, हम कल आएंगे
kam se kam ek din lagega
Is this a gift for someone?`;

const lines = (s: string) => s.trim().split('\n');

test('a promise of money is noticed in plain words, in every language the desk writes', () => {
  assert.deepEqual(
    lines(PROMISES).filter((l) => !soundsLikePromise(l)),
    [],
  );
});

test('a promise in the middle of a long message is noticed too', () => {
  const talk = 'We are sorry that nobody came to you yesterday. ';
  assert.equal(soundsLikePromise(talk.repeat(10) + 'We will compensate you. ' + talk.repeat(9)), true);
  assert.equal(soundsLikePromise(talk.repeat(20)), false);
});

test('ordinary sentences about money, time and addresses pass without a question', () => {
  assert.deepEqual(lines(PLAIN).filter(soundsLikePromise), []);
});
