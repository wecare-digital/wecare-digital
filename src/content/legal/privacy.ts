import type { LegalSection } from './types';

export const PRIVACY_UPDATED = '2026-12-08';

export const PRIVACY_INTRO: string[] = [
  'This policy explains what personal data WECARE.DIGITAL collects, why we collect it, who we share it with, how long we keep it, and what you can ask us to do about it.',
  'WECARE.DIGITAL is a brand of WECARE.DIGITAL BHARATWORKS. In this policy, "we" and "us" mean that business, and "you" means anyone whose personal data we handle.',
  'Read this policy together with our Terms of Service at /terms/ and any additional privacy notice applicable to a particular service.',
  'We request separate, specific consent where required for a particular use of personal data.',
];

export const PRIVACY_SECTIONS: LegalSection[] = [
  {
    number: '1', heading: 'What this policy covers', id: 's1',
    paragraphs: [
      'This policy covers our websites and apps, your account, orders and deliveries, appointments and bookings, professional and expert services, documentation and processing work, travel and experience services, digital products, subscriptions and memberships, partner and referral programmes, gift cards and promotions, customer support and grievances, and enterprise or institutional services.',
      'Independent sellers, service providers and payment companies may provide services through our platform. Where they independently determine the purposes and means of processing your data, their own privacy terms and responsibilities apply.',
    ],
  },
  {
    number: '2', heading: 'Definition of personal data', id: 's2',
    paragraphs: [
      'Personal data means information relating to an identified or identifiable person, including information identifiable in combination with other data. Any broader definition under applicable law also applies.',
      'It includes what you give us directly, what we observe as you use the platform, and what we receive from third parties who are allowed to share it.',
    ],
  },
  {
    number: '3', heading: 'Categories of personal data', id: 's3',
    paragraphs: [
      'The personal data we collect depends on the service and the information necessary to provide it.',
    ],
  },
  {
    number: '3.1', heading: 'Account and contact details', id: 's3-1',
    paragraphs: [
      'Your name, email address, phone number, username or account identifier, information needed to sign in and verify your identity, contact preferences, and any profile details you choose to add or that a particular service requires.',
    ],
  },
  {
    number: '3.2', heading: 'Transactions', id: 's3-2',
    paragraphs: [
      'When you buy, book or request something we handle the order or booking details, what was requested, billing and delivery information, the amount, payment status, any refund or cancellation, invoices, gift card or account credit, and your transaction history.',
      'Payments are processed by independent banks and payment gateways. Depending on the method, we receive a transaction reference, a status, and limited payment details from the processor.',
      'Where a payment provider collects your card or bank credentials directly, those credentials are held under that provider\'s privacy and security practices, not ours.',
      'If you make a voluntary contribution, we may collect the contribution and article references, amount, currency, payment details and status, date, and any refund or reversal, to process and account for it.',
      'If you buy or use a gift card, coupon or credit, we may collect its code, balance, status and redemption history linked to your transaction. Relevant payment or commerce providers may also handle those details.',
    ],
  },
  {
    number: '3.3', heading: 'Information you submit for a service', id: 's3-3',
    paragraphs: [
      'Depending on the service this can include documents, photographs, forms, application details, appointment information, instructions, preferences, identity or eligibility evidence, professional-service information, travel details, and anything else needed to complete your request.',
      'Some services may require sensitive information, including health records, financial information, identity documents or confidential consultation details. We collect it only where necessary for a lawful purpose and obtain prior consent in the legally required form where applicable. Additional service-specific privacy notices may apply.',
      'The free MatterCount energy calculator, CBAM supplier pack, permit tracker and Scope 1 and 2 inventory process the information you enter or import in your browser. These tools do not send those entries to our servers or persist them on our behalf. Save any export you want to keep; you control the files you save or share. Browser notification permission for the permit tracker is optional and its notifications are local. General website usage and analytics data remain subject to sections 3.5, 3.7 and 12.',
    ],
  },
  {
    number: '3.4', heading: 'Communications and service correspondence', id: 's3-4',
    paragraphs: [
      'We process correspondence and information submitted by email, telephone, messaging services, on-platform messaging, web forms, support requests and social media.',
      'Notice or authorisation is obtained before recording calls, consultations or other interactions where required by law.',
    ],
  },
  {
    number: '3.5', heading: 'Device and usage data', id: 's3-5',
    paragraphs: [
      'We may automatically collect IP addresses, browser and device information, identifiers associated with your device or visit, information about how and when you use the service, how you reached it, and information needed to diagnose problems and protect your security.',
      'When you choose voice search, we use your browser’s speech recognition feature and the text it returns for your search. Depending on your browser, microphone audio may be processed on your device or sent to the browser’s speech recognition service. That provider’s settings and privacy information apply to its processing. You can use typed search instead, stop listening, or manage microphone permissions in your browser or device settings. Avoid entering confidential or unnecessary personal information in search fields.',
      'Searching within these Terms of Service or this Privacy Policy matches your query against the document text already loaded on the page.',
    ],
  },
  {
    number: '3.6', heading: 'Location', id: 's3-6',
    paragraphs: [
      'Some services use approximate or precise location - for delivery, local availability, navigation, or a feature that depends on where you are.',
      'Where a device permission or consent is required, we ask for it first. You can change or withdraw location permissions in your device or browser settings at any time.',
    ],
  },
  {
    number: '3.7', heading: 'Cookies and similar technologies', id: 's3-7',
    paragraphs: [
      'We use cookies and similar technologies for sign-in, preferences, security, performance, analytics, communications and advertising, as applicable.',
      'These include cookies, information stored in your browser, tracking pixels, tags and similar identifiers. Essential technologies help you sign in, keep the service secure and use the features you request. Optional technologies may help us understand usage, measure advertising or personalise your experience.',
      'We may use Google Tag Manager and Meta Pixel on our websites to understand how our services are used and measure advertising. The information collected depends on the services you use and your browser settings. You can restrict cookies through your browser, but blocking essential cookies may prevent you from signing in or using certain features.',
      'Where prior consent is required by law, optional technologies must not be used until the required consent is obtained. You can also contact one@wecare.digital about your choices. Changing your browser\'s cookie settings may not stop information being shared directly with service providers or withdraw consent you have already given. Sections 6 and 12 explain your choices.',
    ],
  },
  {
    number: '3.8', heading: 'Data we receive from others', id: 's3-8',
    paragraphs: [
      'We may receive personal data about you from sellers and service providers, payment providers, delivery partners, login providers, an organisation arranging your access to a service, your authorised representative, referral partners, public sources, and public authorities where the law permits it.',
    ],
  },
  {
    number: '4', heading: 'Sources of personal data', id: 's4',
    paragraphs: [
      'We collect information when you create an account, browse, make an order or booking, submit documents or forms, contact us, join an offer or event, use payment or delivery services, leave a review or use cookies.',
      'We also receive data from authorised third parties where it is genuinely needed for a service you asked for, or for security, fraud prevention or verification.',
    ],
  },
  {
    number: '5', heading: 'Purposes of processing', id: 's5',
    paragraphs: [
      'We use personal data to manage accounts, fulfil orders and service requests, coordinate providers and deliveries, process payments, refunds, contributions, gift cards and credits, handle documents and bookings, manage subscriptions, offers and referrals, personalise services, communicate with you, provide support, verify identity or eligibility, protect accounts, prevent fraud, improve services, resolve disputes and comply with law.',
      'Materially unrelated processing requires an appropriate lawful basis, including fresh consent where required.',
    ],
  },
  {
    number: '6', heading: 'Consent and other lawful grounds', id: 's6',
    paragraphs: [
      'Where processing relies on consent, we explain what data is collected, the specified purpose, relevant recipients and the means of exercising your rights, and obtain free, specific, informed and affirmative consent in the legally required form.',
      'You may decline to provide personal data or withdraw consent at any time through the service\'s consent controls or by writing to one@wecare.digital. Withdrawal is as easy as giving consent where required by law. It does not affect processing lawfully carried out before withdrawal; we stop processing that relies on withdrawn consent, except where continued processing is permitted or required by law.',
      'If we need certain personal data to provide a service you have requested, withdrawing consent or asking us to delete that data may mean we cannot start or continue the service. We will tell you when this applies.',
      'We may process data without consent only where applicable law permits or requires it, including for compliance with a legal obligation or a legally recognised ground for processing.',
      'Where required, a consent notice identifies the personal data requested, the specific purposes and service or use enabled by that processing, and accessible routes for withdrawal, rights requests and complaints. Separate consent is required for a new purpose that is not covered by an existing lawful ground. Acceptance of the Terms or mere use of the website is not consent to unrelated marketing or data processing.',
      'We apply the Digital Personal Data Protection Act, 2023 and the Digital Personal Data Protection Rules, 2025 as their respective requirements come into effect. Your existing legal protections continue to apply.',
    ],
  },
  {
    number: '7', heading: 'Children', id: 's7',
    paragraphs: [
      'For data-protection purposes in India, a child is a person under 18 years of age. Eligibility to contract is governed by applicable law.',
      'When required by law, we obtain verifiable parental or lawful guardian consent before processing a child\'s personal data.',
      'We do not process children\'s data in a manner prohibited by law, including prohibited tracking, behavioural monitoring, targeted advertising or processing likely to harm a child\'s well-being.',
      'If you believe a child\'s data has been collected without required consent, contact one@wecare.digital.',
    ],
  },
  {
    number: '8', heading: 'Professional and consultation information', id: 's8',
    paragraphs: [
      'Some services involve professionals, experts, practitioners or institutions.',
      'Personal data provided in connection with professional services is accessible only as necessary for the relevant service, subject to applicable confidentiality and legal requirements.',
      'Consultation information remains subject to applicable privacy protections.',
      'We will disclose it only where the law requires it, where it is necessary to address a serious and legally recognised safety risk, where you authorise it, where sharing is necessary to provide the service you asked for, or where another lawful basis applies.',
      'Individual professionals may owe you additional duties of confidentiality beyond this policy.',
    ],
  },
  {
    number: '9', heading: 'Organisation-sponsored services', id: 's9',
    paragraphs: [
      'An employer, school, or other organisation may arrange or fund a service for you.',
      'The sponsoring organisation provides information necessary to establish eligibility and administer access.',
      'Disclosures to sponsoring organisations are governed by the arrangement, applicable service terms and law. Aggregate or de-identified reporting is used where possible.',
      'Sponsorship alone does not authorise disclosure of personal consultation content. Disclosure requires your authorisation, disclosed necessity for service provision, or a legal requirement.',
    ],
  },
  {
    number: '10', heading: 'Disclosure of personal data', id: 's10',
    paragraphs: [
      'We share personal data as needed to provide and support services, complete transactions, protect users and comply with law.',
    ],
  },
  {
    number: '10.1', heading: 'Sellers and service providers', id: 's10-1',
    paragraphs: [
      'When you order something supplied by an independent seller or provider, we pass on what they need to fulfil and support the transaction. They may have their own legal and professional duties over that information.',
    ],
  },
  {
    number: '10.2', heading: 'Data processing service providers', id: 's10-2',
    paragraphs: [
      'We use service providers for hosting, communications, sign-in, customer support, analytics, security, payments, delivery, document processing and appointments.',
      'Service providers process data for the relevant service under applicable confidentiality, contractual and data-protection requirements. Where sensitive personal information is disclosed to a third party, we obtain prior permission unless the disclosure is otherwise permitted or required by law.',
      'Depending on the service, providers may include Amazon Web Services for hosting, storage and secure sign-in services; Google and Meta services for permitted measurement, advertising or communications; Razorpay and other payment processors for transactions; and authorised communications, delivery, document-processing and professional-service partners. Other providers may be involved depending on the service you use. You may contact us for information about the recipients of your personal data as provided by law.',
      'Where we process personal data on behalf of an enterprise customer under a service agreement, the agreement and applicable law govern how we handle and protect personal data, any other providers authorised to process it, how we assist with personal data requests, and how we return or delete the data. A business customer that determines how and why it uses personal data remains responsible for collecting and using that data lawfully.',
    ],
  },
  {
    number: '10.3', heading: 'Payment providers', id: 's10-3',
    paragraphs: [
      'What is needed to complete a payment, refund, chargeback or payment investigation passes between us and payment gateways, banks and card networks. They handle it under their own privacy terms and regulatory duties.',
    ],
  },
  {
    number: '10.4', heading: 'Delivery partners', id: 's10-4',
    paragraphs: [
      'Delivery names, addresses, phone numbers and other details needed to complete a delivery are shared with couriers, sellers, warehouses and other fulfilment partners.',
    ],
  },
  {
    number: '10.5', heading: 'Organisations that fund your access', id: 's10-5',
    paragraphs: [
      'Where an organisation arranges or pays for a service, we share what is needed to administer eligibility, billing and participation - as described for that service, and as the law allows. Section 9 sets the limits.',
    ],
  },
  {
    number: '10.6', heading: 'Legal and regulatory disclosure', id: 's10-6',
    paragraphs: [
      'We disclose data where it is necessary or legally required to comply with the law or legal process, respond to a competent authority, protect someone\'s rights or safety, investigate fraud, prevent a security incident, enforce our agreements, or bring or defend a legal claim.',
    ],
  },
  {
    number: '10.7', heading: 'Business restructuring', id: 's10-7',
    paragraphs: [
      'If WECARE.DIGITAL is restructured, acquired, merged, financed or sold, personal data may transfer as part of that transaction, subject to the law and to appropriate safeguards.',
    ],
  },
  {
    number: '11', heading: 'Publicly shared content', id: 's11',
    paragraphs: [
      'Reviews, ratings, comments and profile content submitted for public display are visible to others. Publish only information you intend to make public.',
      'Our rights over content you submit are set out in the Terms of Service at /terms/.',
      'Giving us personal data for one purpose does not authorise us to use it in promotion or advertising. Where the law requires separate permission for that, we obtain it.',
    ],
  },
  {
    number: '12', heading: 'Analytics, advertising and marketing', id: 's12',
    paragraphs: [
      'We use analytics to understand service usage and performance, subject to applicable consent and privacy requirements. Where practicable, we use aggregated or de-identified information.',
      'Marketing messages carry the consent, unsubscribe or opt-out mechanism the law requires.',
      'Messages necessary for your account, order, booking, payment, a security event, a grievance or a service you asked for continue even if you opt out of marketing. They are not marketing.',
      'Where personalised advertising uses your personal data and the law requires consent or a specific choice, we provide that choice.',
      'To measure advertising, we may share information about pages you visit, actions you take, your device or browser, identifiers, how you reached our services and permitted information about purchases or other responses to advertising with partners such as Google and Meta. This information may be shared through browser tracking technologies or directly from our services to those partners. An enquiry, purchase, being listed as a contact or acceptance of the Terms does not give us permission for unrelated marketing.',
      'Where we operate a marketplace, we comply with applicable restrictions on using collected consumer information for sales by sellers bearing our marketplace brand or name or for promoting a seller as associated with us. Where the law requires express affirmative consent for that use, we obtain it separately.',
      'To withdraw marketing consent or object to a particular advertising-related use, email one@wecare.digital with the relevant account or service details. We honour your withdrawal or objection as required by law. You may also have privacy choices in your device settings or through the relevant provider.',
    ],
  },
  {
    number: '13', heading: 'Automated processing', id: 's13',
    paragraphs: [
      'Certain services use automated tools, including artificial intelligence, to assist with communication, documentation, content, service requests, account security, fraud prevention and service improvement.',
      'Where these tools process personal data, the purposes, lawful grounds, recipients, retention and safeguards in this policy apply. Where required, we obtain consent and provide additional information about the processing.',
      'For questions or a request to review an automated decision that materially affects you, contact one@wecare.digital.',
      'Where a service uses an external artificial intelligence (AI) provider, that provider may process the information you submit and the results it generates to provide the feature you request. The provider, reasons for using your information, how long it is kept and any use for AI training depend on the service and the conditions disclosed to you. We do not treat submission of personal or confidential data for a requested service as blanket consent for unrelated model training; a separate lawful basis is required for such use.',
    ],
  },
  {
    number: '14', heading: 'International data transfers', id: 's14',
    paragraphs: [
      'Some service providers may process personal data outside your country.',
      'International transfers are subject to applicable restrictions and safeguards. Where sensitive personal information is transferred under the applicable Indian rules, the recipient must maintain the required level of protection, and the transfer must be necessary for a lawful contract or have the required consent.',
      'We will change, restrict or stop a transfer arrangement where the law or a government direction requires it.',
      'Our hosting, communications and other service providers may handle personal data in more than one country. Any transfer is subject to applicable legal restrictions and safeguards. You may contact us for information about transfers of your personal data as required by law.',
    ],
  },
  {
    number: '15', heading: 'Data retention', id: 's15',
    paragraphs: [
      'We retain personal data only for as long as necessary for the specified lawful purpose or as required by law. Retention depends on the data category, the service, statutory periods and any outstanding lawful dispute or obligation.',
      'Data may be retained for an active transaction or ongoing service; account administration; financial, tax and accounting records; statutory record-keeping; transaction security; fraud prevention; a complaint or dispute; backups; legal claims; and enforcing our agreements.',
      'Contribution, gift-card, coupon and redemption records may be retained for accounting, tax, refunds, fraud prevention and legal requirements, including after the transaction ends.',
      'Certain transaction, security and financial records may be retained after account closure or an erasure request where required or permitted by applicable law. Section 18 explains your rights.',
      'Personal data is deleted, anonymised or de-identified when no longer required.',
      'Account and profile data are retained for account administration and any remaining lawful need; service documents and correspondence for fulfilment, support, and applicable legal or professional obligations; payment and invoice records for the applicable accounting, tax and transaction-dispute periods; and security and consent evidence for legally required record-keeping and protection against misuse. The actual period depends on the relevant data and legal obligation.',
      'Where a statutory minimum retention period applies, including applicable requirements for security logs and processing records under the DPDP Rules, it takes precedence. If copies of your data remain in backups, we access or restore them only for legitimate purposes and delete them in accordance with the applicable backup storage period. We do not retain data solely because an account was once active.',
    ],
  },
  {
    number: '16', heading: 'Protecting your information', id: 's16',
    paragraphs: [
      'We use reasonable safeguards appropriate to the personal data we handle, including access controls, authentication, encryption or masking, and security monitoring, as applicable.',
      'No method of electronic processing is completely secure. Please keep your sign-in and verification details private and contact us if you suspect unauthorised access.',
    ],
  },
  {
    number: '17', heading: 'Personal data incidents', id: 's17',
    paragraphs: [
      'If we become aware of a personal data breach, we take appropriate steps to assess and respond to it.',
      'We notify affected people and competent authorities when required by law. Notifications include the information required by applicable law, including relevant protective steps.',
      'Where the applicable DPDP breach-notification rules require it, affected individuals are informed without undue delay and the Data Protection Board is given the required initial information and subsequent details within the prescribed period, including any lawful extension.',
    ],
  },
  {
    number: '18', heading: 'Your rights', id: 's18',
    paragraphs: [
      'Subject to applicable law, you may request access to your personal data, a summary of processing and information about recipients of the data; correction, completion or updating; erasure; withdrawal of consent; and redress of a privacy grievance.',
      'You may nominate an individual to exercise applicable rights in the event of your death or incapacity, where provided by law.',
      'Send requests to one@wecare.digital, identifying the service or account concerned and your registered email address or phone number where applicable. We may request proportionate information to verify your identity or the authority of a representative. Do not send passwords or verification codes.',
      'An erasure request does not require deletion of information that we must retain by law or are otherwise lawfully permitted to retain. If we cannot fulfil a request, we explain the reason as permitted by law.',
      'You can ask us about your personal data, exercise your rights or make a complaint using the email address above, without buying another service. We may explain how we use your data and how long we need to keep it, verify your request as necessary, and tell you about any legal limitations or further steps. We handle requests within the time limits required by law.',
    ],
  },
  {
    number: '19', heading: 'Account closure', id: 's19',
    paragraphs: [
      'To request deletion of your WECARE.DIGITAL website or app account and associated personal data, email one@wecare.digital with the subject Account and Data Deletion Request. Identify the app or service and the registered email address or phone number. You do not need to reinstall an app to submit this request. Where an account-deletion option is available in the app or platform, you may also use it.',
      'We verify your identity or authority and handle deletion of the account and associated data in accordance with applicable law. Temporarily disabling your account does not delete your account or personal data. Where legitimate retention is necessary, we retain only the relevant records for the applicable purpose and period and explain the limitation as permitted by law.',
      'Closing an account does not delete every record immediately. Data may be kept for completed transactions, legal obligations, fraud prevention, security, an unresolved dispute, or backups. Section 15 describes the retention criteria.',
    ],
  },
  {
    number: '20', heading: 'Your contact preferences', id: 's20',
    paragraphs: [
      'You can manage communication preferences through the platform, an unsubscribe link, your device settings, or by contacting us.',
      'To respect and demonstrate your communication choices, we may retain evidence of consent or withdrawal, including the communication channel, purpose, source, date and time, status, any evidence reference and applicable expiry. We use this information to apply your preferences and meet applicable record-keeping requirements, subject to section 15.',
      'Opting out of marketing does not stop messages needed for your account, order, booking, payment, security or complaint.',
    ],
  },
  {
    number: '21', heading: 'Other websites and services', id: 's21',
    paragraphs: [
      'The platform links to independent websites, apps and services. We do not control how they handle your data.',
      'When you leave our platform, or deal directly with an independent provider, their privacy information and terms apply.',
    ],
  },
  {
    number: '22', heading: 'Changes to this policy', id: 's22',
    paragraphs: [
      'We may update this policy to reflect changes in our services, data-handling practices or applicable law.',
      'Where a change materially affects how we handle your data, or where the law requires notice, we give notice.',
      'Silence, inactivity and continued use do not constitute fresh consent where separate affirmative consent is required.',
      'You may ask us which privacy notice applies to a particular service or period. If a new or materially different processing purpose requires consent, we seek that consent rather than relying on a general policy update.',
    ],
  },
  {
    number: '23', heading: 'Questions and complaints', id: 's23',
    paragraphs: [
      'For any question, request or complaint about your personal data, contact our Privacy and Grievance Desk: email one@wecare.digital, or call +91 9330994400. Our postal address is in section 24.',
      'We may ask for information necessary to verify your identity or authority. We address privacy grievances promptly and within one month of receipt, or any shorter deadline required by law.',
      'If our grievance process does not resolve your complaint, you may approach the competent authority, regulator, court or statutory forum, including the Data Protection Board of India when the relevant complaint procedure is applicable, after completing any procedure required by law.',
      'Your request may be made through the Privacy and Grievance Desk even if you no longer have access to your account. A privacy grievance does not limit your right to a competent statutory remedy or any shorter time limit required by law.',
    ],
  },
  {
    
    number: '23.1', heading: 'Governing law and disputes', id: 's23-1',
    paragraphs: [
      'This policy is governed by the laws of India.',
      'Nothing in this policy or our Terms of Service limits any data-protection or other statutory rights, duties or remedies that cannot lawfully be restricted.',
      'Privacy and statutory grievance procedures are described in section 23; competent Consumer Commissions and other applicable statutory forums retain jurisdiction.',
      'For a dispute about this policy that is not within the jurisdiction of a mandatory statutory, consumer or data-protection forum, the courts of competent jurisdiction in Kolkata, West Bengal have jurisdiction, subject to the law.',
      'See section 39 of our Terms of Service for general dispute provisions.',
    ],
  },
  {
    number: '24', heading: 'Who we are and how to reach us', id: 's24',
    paragraphs: [
      'Brand: WECARE.DIGITAL, operated under the business name WECARE.DIGITAL BHARATWORKS.',
      'Address: The W.B.S.I.D.C. Building, Unit 1/20 81/2/7, Phears Lane, Kolkata, West Bengal 700012, India.',
      'For questions or complaints about personal data, email one@wecare.digital or call +91 9330994400.',
    ],
  },
];
