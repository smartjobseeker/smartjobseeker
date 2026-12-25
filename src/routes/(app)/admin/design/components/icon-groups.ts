/** The icons the dashboard uses, grouped for the gallery. */
import {
	faArrowLeft,
	faArrowRight,
	faBan,
	faBars,
	faBell,
	faBook,
	faBookmark,
	faBriefcase,
	faBullseye,
	faBuilding,
	faCalendar,
	faCalendarDays,
	faCamera,
	faChartBar,
	faCheck,
	faCheckCircle,
	faChevronDown,
	faChevronLeft,
	faChevronRight,
	faChevronUp,
	faCircle,
	faCloud,
	faCloudUploadAlt,
	faCode,
	faCog,
	faComments,
	faCopy,
	faDatabase,
	faDesktop,
	faDownload,
	faEnvelope,
	faExclamationTriangle,
	faExternalLink,
	faExternalLinkAlt,
	faEye,
	faEyeSlash,
	faFile,
	faFileAlt,
	faFileArchive,
	faFileImport,
	faForward,
	faGauge,
	faGlobe,
	faGraduationCap,
	faGripVertical,
	faHistory,
	faHome,
	faImage,
	faKey,
	faLayerGroup,
	faLightbulb,
	faLink,
	faListCheck,
	faLocationDot,
	faMapMarkerAlt,
	faMoneyBillWave,
	faPaperPlane,
	faPencil,
	faPlay,
	faPlus,
	faQuoteLeft,
	faRotate,
	faSearch,
	faShieldAlt,
	faSignOutAlt,
	faSitemap,
	faSliders,
	faSpinner,
	faStop,
	faStickyNote,
	faSync,
	faTag,
	faTimes,
	faTimesCircle,
	faTrash,
	faUndo,
	faUser,
	faUserFriends,
	faUserSecret,
	faUsers,
	faUserTie,
	faWrench,
	faXmark
} from '@fortawesome/free-solid-svg-icons';
import {
	faClock,
	faStar as faStarRegular,
	faTimesCircle as faTimesCircleRegular
} from '@fortawesome/free-regular-svg-icons';
import {
	faGithub,
	faLinkedin,
	faNpm,
	faPython,
	faStackOverflow
} from '@fortawesome/free-brands-svg-icons';
import { faStar } from '@fortawesome/free-solid-svg-icons';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';

// Group icons by category for display
export const iconGroups: { label: string; icons: { name: string; icon: IconDefinition }[] }[] = [
	{
		label: 'Navigation',
		icons: [
			{ name: 'faHome', icon: faHome },
			{ name: 'faArrowLeft', icon: faArrowLeft },
			{ name: 'faArrowRight', icon: faArrowRight },
			{ name: 'faChevronDown', icon: faChevronDown },
			{ name: 'faChevronUp', icon: faChevronUp },
			{ name: 'faChevronLeft', icon: faChevronLeft },
			{ name: 'faChevronRight', icon: faChevronRight },
			{ name: 'faBars', icon: faBars },
			{ name: 'faTimes', icon: faTimes },
			{ name: 'faXmark', icon: faXmark },
			{ name: 'faExternalLink', icon: faExternalLink },
			{ name: 'faExternalLinkAlt', icon: faExternalLinkAlt },
			{ name: 'faSearch', icon: faSearch }
		]
	},
	{
		label: 'Actions',
		icons: [
			{ name: 'faPlus', icon: faPlus },
			{ name: 'faPencil', icon: faPencil },
			{ name: 'faTrash', icon: faTrash },
			{ name: 'faCopy', icon: faCopy },
			{ name: 'faDownload', icon: faDownload },
			{ name: 'faCloudUploadAlt', icon: faCloudUploadAlt },
			{ name: 'faFileImport', icon: faFileImport },
			{ name: 'faPlay', icon: faPlay },
			{ name: 'faStop', icon: faStop },
			{ name: 'faForward', icon: faForward },
			{ name: 'faSync', icon: faSync },
			{ name: 'faRotate', icon: faRotate },
			{ name: 'faUndo', icon: faUndo },
			{ name: 'faSave (faCheck)', icon: faCheck },
			{ name: 'faBan', icon: faBan },
			{ name: 'faSignOutAlt', icon: faSignOutAlt }
		]
	},
	{
		label: 'Status & Feedback',
		icons: [
			{ name: 'faSpinner', icon: faSpinner },
			{ name: 'faCheckCircle', icon: faCheckCircle },
			{ name: 'faTimesCircle', icon: faTimesCircle },
			{ name: 'faExclamationTriangle', icon: faExclamationTriangle },
			{ name: 'faCircle', icon: faCircle },
			{ name: 'faBell', icon: faBell },
			{ name: 'faLightbulb', icon: faLightbulb },
			{ name: 'faEye', icon: faEye },
			{ name: 'faEyeSlash', icon: faEyeSlash },
			{ name: 'faGauge', icon: faGauge }
		]
	},
	{
		label: 'Content & Data',
		icons: [
			{ name: 'faFile', icon: faFile },
			{ name: 'faFileAlt', icon: faFileAlt },
			{ name: 'faFileArchive', icon: faFileArchive },
			{ name: 'faBook', icon: faBook },
			{ name: 'faImage', icon: faImage },
			{ name: 'faCamera', icon: faCamera },
			{ name: 'faLink', icon: faLink },
			{ name: 'faTag', icon: faTag },
			{ name: 'faDatabase', icon: faDatabase },
			{ name: 'faChartBar', icon: faChartBar },
			{ name: 'faQuoteLeft', icon: faQuoteLeft },
			{ name: 'faGripVertical', icon: faGripVertical }
		]
	},
	{
		label: 'Dashboard Sections',
		icons: [
			{ name: 'faBriefcase', icon: faBriefcase },
			{ name: 'faBullseye', icon: faBullseye },
			{ name: 'faListCheck', icon: faListCheck },
			{ name: 'faBookmark', icon: faBookmark },
			{ name: 'faPaperPlane', icon: faPaperPlane },
			{ name: 'faEnvelope', icon: faEnvelope },
			{ name: 'faMoneyBillWave', icon: faMoneyBillWave },
			{ name: 'faUserTie', icon: faUserTie },
			{ name: 'faComments', icon: faComments },
			{ name: 'faStickyNote', icon: faStickyNote },
			{ name: 'faUser', icon: faUser },
			{ name: 'faUsers', icon: faUsers },
			{ name: 'faUserFriends', icon: faUserFriends },
			{ name: 'faUserSecret', icon: faUserSecret },
			{ name: 'faCog', icon: faCog },
			{ name: 'faSliders', icon: faSliders },
			{ name: 'faShieldAlt', icon: faShieldAlt },
			{ name: 'faDesktop', icon: faDesktop }
		]
	},
	{
		label: 'Job & Profile',
		icons: [
			{ name: 'faBuilding', icon: faBuilding },
			{ name: 'faLocationDot', icon: faLocationDot },
			{ name: 'faMapMarkerAlt', icon: faMapMarkerAlt },
			{ name: 'faCalendar', icon: faCalendar },
			{ name: 'faCalendarDays', icon: faCalendarDays },
			{ name: 'faGlobe', icon: faGlobe },
			{ name: 'faGraduationCap', icon: faGraduationCap },
			{ name: 'faCode', icon: faCode },
			{ name: 'faWrench', icon: faWrench },
			{ name: 'faCloud', icon: faCloud },
			{ name: 'faKey', icon: faKey },
			{ name: 'faHistory', icon: faHistory },
			{ name: 'faSitemap', icon: faSitemap },
			{ name: 'faLayerGroup', icon: faLayerGroup },
			{ name: 'faStar (solid)', icon: faStar }
		]
	},
	{
		label: 'Regular (outlined)',
		icons: [
			{ name: 'faClock', icon: faClock },
			{ name: 'faStar (regular)', icon: faStarRegular },
			{ name: 'faTimesCircle (regular)', icon: faTimesCircleRegular }
		]
	},
	{
		label: 'Brands',
		icons: [
			{ name: 'faGithub', icon: faGithub },
			{ name: 'faLinkedin', icon: faLinkedin },
			{ name: 'faNpm', icon: faNpm },
			{ name: 'faPython', icon: faPython },
			{ name: 'faStackOverflow', icon: faStackOverflow }
		]
	}
];
