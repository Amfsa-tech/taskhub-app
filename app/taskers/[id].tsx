import { Redirect, useLocalSearchParams } from 'expo-router';
export default function SharedTaskerProfile() {
 const {id}=useLocalSearchParams<{id:string}>();
 return <Redirect href={{pathname:'/tasker-profile',params:{id}}} />;
}
