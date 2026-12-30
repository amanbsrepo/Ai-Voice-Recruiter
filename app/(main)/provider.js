import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import React from 'react'
import { AppSidebar } from './_components/AppSidebar'
import WelcomeContainer from './dashboard/_components/WelcomeContainer'

function DashboardProvider({ children }){
  return (
    <SidebarProvider>
     <AppSidebar></AppSidebar>
      <div className='w-full p-10'>
            <SidebarTrigger className="m-3 md:hidden" />
            <WelcomeContainer/>
        {children}
     </div>
    </SidebarProvider>
    
  )
}

export default DashboardProvider