Pod::Spec.new do |s|
  s.name = 'GloupsAppleHealth'
  s.version = '1.0.0'
  s.summary = 'Read-only Apple Health access for Gloups.'
  s.homepage = 'https://github.com/GloupsApp/gloups-health'
  s.license = { :type => 'Proprietary' }
  s.author = 'Gloups'
  s.source = { :git => 'https://github.com/GloupsApp/gloups-health.git' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.frameworks = 'HealthKit'
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
