import React, { useState } from 'react'
import { Calendar, Car, Clock, HardHat } from 'lucide-react'
import ImportantDatesTab from './ImportantDatesTab'
import VehicleManagementTab from './VehicleManagementTab'
import ShiftPlanningTab from './ShiftPlanningTab'
import SubcontractorWorkspaceTab from './SubcontractorWorkspaceTab'
import { SubTabsNav } from '../ui/SubTabsNav'

const subTabs = [
  { id: 'dates', label: 'Dates', icon: <Calendar size={15} /> },
  { id: 'vehicles', label: 'Vehicles', icon: <Car size={15} /> },
  { id: 'shift-planning', label: 'Shift Planning', icon: <Clock size={15} /> },
  { id: 'subcontractor', label: 'Sub-Contractor', icon: <HardHat size={15} /> },
]

export default function OperationsTab({ initialSubTab = 'dates' }) {
  const [activeSubTab, setActiveSubTab] = useState(initialSubTab)
  const [prevInitialSubTab, setPrevInitialSubTab] = useState(initialSubTab)

  if (initialSubTab && initialSubTab !== prevInitialSubTab) {
    setPrevInitialSubTab(initialSubTab)
    setActiveSubTab(initialSubTab)
  }

  return (
    <div className="flex flex-col h-full bg-white" style={{ fontFamily: "'Inter', sans-serif" }}>
      <SubTabsNav
        tabs={subTabs}
        activeTabId={activeSubTab}
        onTabChange={(tab) => setActiveSubTab(tab.id)}
      />

      {activeSubTab === 'dates' && <ImportantDatesTab />}
      {activeSubTab === 'vehicles' && <VehicleManagementTab initialSubTab="mileage-tracker" />}
      {activeSubTab === 'shift-planning' && <ShiftPlanningTab />}
      {activeSubTab === 'subcontractor' && <SubcontractorWorkspaceTab />}
    </div>
  )
}
